import type {
  AIBrainState,
  BacktestReport,
  BacktestTrade,
  Candle,
  RiskConfig,
  Timeframe,
  TrackedSignal,
} from '../types/trading';
import { analyzeMarket } from './analyzer';
import { learnFromClosedSignal, migrateBrain } from './learner';
import { createSignalFromAnalysis, evaluateSignalStep, isSignalOpen } from './tracker';

export interface BacktestOptions {
  candlesBySymbol: Record<string, Candle[]>;
  htfCandlesBySymbol?: Record<string, Candle[]>;
  macroCandlesBySymbol?: Record<string, Candle[]>;
  timeframe: Timeframe;
  initialBrain: AIBrainState;
  risk: RiskConfig;
  initialBalance: number;
  enableOnlineLearning: boolean;
  /** Evaluate every N bars to keep mobile CPU responsive */
  stepBars?: number;
}

/**
 * Strict no-lookahead walk-forward backtester.
 * At each step t, the analyzer only sees candles[0..t] (and higher-timeframe candles ending <= t).
 * When a trade closes on future bars, if enableOnlineLearning is true, the AI brain updates
 * online from that closed trade and uses the updated weights for subsequent bars.
 */
export function runWalkForwardBacktest(options: BacktestOptions): {
  report: BacktestReport;
  trainedBrain: AIBrainState;
} {
  const {
    candlesBySymbol,
    htfCandlesBySymbol,
    macroCandlesBySymbol,
    timeframe,
    risk,
    initialBalance,
    enableOnlineLearning,
    stepBars = 2,
  } = options;

  let brain: AIBrainState = migrateBrain(structuredClone(options.initialBrain));
  const symbols = Object.keys(candlesBySymbol).filter((s) => candlesBySymbol[s].length >= 90);

  let balance = initialBalance;
  let peakBalance = initialBalance;
  let maxDrawdownPct = 0;
  const trades: BacktestTrade[] = [];
  const equityCurve: Array<{ time: number; balance: number }> = [];

  for (const symbol of symbols) {
    const candles = candlesBySymbol[symbol];
    const htfAll = htfCandlesBySymbol?.[symbol];
    const macroAll = macroCandlesBySymbol?.[symbol];
    let active: TrackedSignal | null = null;
    const warmup = 80;

    for (let i = warmup; i < candles.length - 1; i++) {
      const bar = candles[i];
      const barMs = bar.time * 1000;

      if (active && isSignalOpen(active)) {
        const res = evaluateSignalStep(active, bar, risk, barMs);
        active = res.signal;
        if (res.justClosed) {
          balance = Math.max(1, balance + active.totalPnlUsdt);
          if (balance > peakBalance) peakBalance = balance;
          const dd = peakBalance > 0 ? ((peakBalance - balance) / peakBalance) * 100 : 0;
          if (dd > maxDrawdownPct) maxDrawdownPct = dd;

          const outcome: BacktestTrade['outcome'] =
            active.rMultiple > 0.12 ? 'WIN' : active.rMultiple < -0.12 ? 'LOSS' : 'BREAKEVEN';

          trades.push({
            symbol,
            side: active.side,
            grade: active.grade ?? 'B',
            entryTime: active.activatedAt ?? active.createdAt,
            exitTime: barMs,
            entry: active.fillPrice,
            exitPrice: active.currentPrice,
            rMultiple: Number(active.rMultiple.toFixed(2)),
            pnlUsdt: Number(active.totalPnlUsdt.toFixed(2)),
            confidence: active.confidence,
            regime: active.regime,
            outcome,
          });

          equityCurve.push({ time: barMs, balance: Number(balance.toFixed(2)) });

          if (enableOnlineLearning) {
            brain = learnFromClosedSignal(brain, active, { learningRate: 0.1 }).brain;
          }
          active = null;
        }
        continue;
      }

      if ((i - warmup) % stepBars !== 0) continue;

      const slice = candles.slice(Math.max(0, i - 180), i + 1);
      const htfSlice = htfAll ? htfAll.filter((c) => c.time <= bar.time) : undefined;
      const macroSlice = macroAll ? macroAll.filter((c) => c.time <= bar.time) : undefined;

      const analysis = analyzeMarket({
        symbol,
        timeframe,
        candles: slice,
        htfCandles: htfSlice,
        macroCandles: macroSlice,
        source: 'simulated',
        brain,
        minConfidence: Math.max(54, risk.minConfidence - 3),
        minRiskReward: risk.minRiskReward,
        minSignalGrade: risk.minSignalGrade === 'A+' ? 'A' : 'B',
        includeOverlays: false,
      });

      if (analysis && analysis.side !== 'NEUTRAL') {
        active = createSignalFromAnalysis({
          analysis,
          balanceUsdt: balance,
          risk,
          executionMode: 'paper',
          nowMs: barMs,
        });
      }
    }
  }

  trades.sort((a, b) => a.exitTime - b.exitTime);
  const wins = trades.filter((t) => t.outcome === 'WIN').length;
  const losses = trades.filter((t) => t.outcome === 'LOSS').length;
  const breakevens = trades.filter((t) => t.outcome === 'BREAKEVEN').length;
  const decided = wins + losses;
  const grossProfit = trades.filter((t) => t.pnlUsdt > 0).reduce((s, t) => s + t.pnlUsdt, 0);
  const grossLoss = trades.filter((t) => t.pnlUsdt < 0).reduce((s, t) => s + Math.abs(t.pnlUsdt), 0);
  const totalR = trades.reduce((s, t) => s + t.rMultiple, 0);

  return {
    report: {
      symbols,
      timeframe,
      totalTrades: trades.length,
      wins,
      losses,
      breakevens,
      winRatePct: decided > 0 ? Number(((wins / decided) * 100).toFixed(1)) : 0,
      profitFactor:
        grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 9.99 : 0,
      totalReturnPct: Number((((balance - initialBalance) / initialBalance) * 100).toFixed(2)),
      maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
      expectancyR: trades.length > 0 ? Number((totalR / trades.length).toFixed(2)) : 0,
      finalBalance: Number(balance.toFixed(2)),
      initialBalance,
      equityCurve,
      trades: trades.slice(-60).reverse(),
      learnedApplied: enableOnlineLearning,
    },
    trainedBrain: brain,
  };
}
