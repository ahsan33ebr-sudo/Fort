import { describe, expect, it } from 'vitest';
import { adx, atr, bollingerBands, ema, macd, rsi, sma, supertrend } from '../indicators';
import { analyzeCandlePatterns, analyzeMarketStructure } from '../structure';
import { analyzeMarket } from '../analyzer';
import { ALL_FACTORS, createInitialBrain, learnFromClosedSignal } from '../learner';
import {
  closeSignalManually,
  createSignalFromAnalysis,
  evaluateSignalStep,
} from '../tracker';
import { parseChannelSignal, verifyChannelSignal } from '../signalParser';
import { runWalkForwardBacktest } from '../backtester';
import { validatePreTradeSafety } from '../../services/exchanges';
import { getSimulatedCandles } from '../../services/marketData';
import { createDefaultSettings } from '../../services/storage';
import { formatUsdt, toPersianDigitsNormalized } from '../../utils/format';
import type { Candle } from '../../types/trading';

function makeTrendCandles(count: number, start: number, stepPct: number): Candle[] {
  const out: Candle[] = [];
  let p = start;
  const baseTime = 1_700_000_000;
  for (let i = 0; i < count; i++) {
    const open = p;
    const wave = Math.sin(i * 0.35) * Math.abs(stepPct) * 0.25;
    const close = open * (1 + stepPct + wave);
    const high = Math.max(open, close) * 1.003;
    const low = Math.min(open, close) * 0.997;
    out.push({
      time: baseTime + i * 900,
      open,
      high,
      low,
      close,
      volume: 1000 + i * 15,
    });
    p = close;
  }
  return out;
}

describe('Technical Indicators', () => {
  it('computes SMA and EMA accurately', () => {
    const vals = [10, 20, 30, 40, 50];
    const s = sma(vals, 3);
    expect(s[0]).toBeNull();
    expect(s[1]).toBeNull();
    expect(s[2]).toBeCloseTo(20, 5);
    expect(s[4]).toBeCloseTo(40, 5);

    const e = ema(vals, 3);
    expect(e[2]).toBeCloseTo(20, 5);
    expect(e[3]).toBeCloseTo(30, 5);
    expect(e[4]).toBeCloseTo(40, 5);
  });

  it('computes RSI near extremes for monotonic trends', () => {
    const up = Array.from({ length: 40 }, (_, i) => 100 + i * 2);
    const down = Array.from({ length: 40 }, (_, i) => 200 - i * 2);
    const rUp = rsi(up, 14);
    const rDown = rsi(down, 14);
    expect(rUp[39]!).toBeGreaterThan(95);
    expect(rDown[39]!).toBeLessThan(5);
  });

  it('computes MACD, Bollinger, ATR, ADX, Supertrend cleanly', () => {
    const candles = makeTrendCandles(120, 1000, 0.004);
    const closes = candles.map((c) => c.close);
    const m = macd(closes);
    expect(m.macd[119]!).toBeGreaterThan(0);

    const bb = bollingerBands(closes, 20, 2);
    expect(bb.upper[119]!).toBeGreaterThan(bb.middle[119]!);
    expect(bb.middle[119]!).toBeGreaterThan(bb.lower[119]!);

    const a = atr(candles, 14);
    expect(a[119]!).toBeGreaterThan(0);

    const d = adx(candles, 14);
    expect(d.adx[119]!).toBeGreaterThan(20);
    expect(d.plusDI[119]!).toBeGreaterThan(d.minusDI[119]!);

    const st = supertrend(candles, 10, 3);
    expect(st.direction[119]).toBe(1);
  });
});

describe('Market Structure & Patterns', () => {
  it('detects bullish engulfing candlestick pattern', () => {
    const candles: Candle[] = [
      { time: 1, open: 105, high: 106, low: 100, close: 101, volume: 100 },
      { time: 2, open: 102, high: 103, low: 98, close: 99, volume: 110 },
      { time: 3, open: 101, high: 102, low: 96, close: 97, volume: 120 },
      { time: 4, open: 96.5, high: 104, low: 96, close: 103.5, volume: 250 },
    ];
    const res = analyzeCandlePatterns(candles, 100);
    expect(res.score).toBeGreaterThan(0.5);
    expect(res.patternsFa.some((p) => p.includes('انگلفینگ صعودی'))).toBe(true);
  });

  it('detects bullish structure in uptrend', () => {
    const candles = makeTrendCandles(100, 100, 0.004);
    const res = analyzeMarketStructure(candles, 2);
    expect(res.score).toBeGreaterThanOrEqual(0);
  });
});

describe('9-Factor AI Analyzer', () => {
  it('produces valid LONG analysis with consistent SL/TP geometry on uptrend', () => {
    const brain = createInitialBrain();
    const candles = makeTrendCandles(200, 3000, 0.003);
    const res = analyzeMarket({
      symbol: 'ETHUSDT',
      timeframe: '15m',
      candles,
      htfCandles: candles,
      source: 'simulated',
      brain,
      minConfidence: 55,
      minRiskReward: 1.2,
    });
    expect(res).not.toBeNull();
    expect(res!.factors).toHaveLength(9);
    expect(res!.rawScore).toBeGreaterThan(0.2);
    expect(res!.confidence).toBeGreaterThanOrEqual(12);
    expect(res!.confidence).toBeLessThanOrEqual(92);
    expect(res!.stopLoss).toBeLessThan(res!.entry);
    expect(res!.takeProfits[0]).toBeGreaterThan(res!.entry);
    expect(res!.takeProfits[1]).toBeGreaterThan(res!.takeProfits[0]);
    expect(res!.takeProfits[2]).toBeGreaterThan(res!.takeProfits[1]);
  });

  it('produces valid SHORT analysis with inverted SL/TP geometry on downtrend', () => {
    const brain = createInitialBrain();
    const candles = makeTrendCandles(200, 3000, -0.003);
    const res = analyzeMarket({
      symbol: 'ETHUSDT',
      timeframe: '15m',
      candles,
      htfCandles: candles,
      source: 'simulated',
      brain,
    });
    expect(res).not.toBeNull();
    expect(res!.rawScore).toBeLessThan(-0.2);
    expect(res!.stopLoss).toBeGreaterThan(res!.entry);
    expect(res!.takeProfits[0]).toBeLessThan(res!.entry);
  });
});

describe('Self-Learning AI Engine', () => {
  it('reduces weight of misleading factor on LOSS and rewards warning factor', () => {
    const initial = createInitialBrain();
    const risk = createDefaultSettings().risk;
    const candles = makeTrendCandles(160, 3000, 0.003);
    const analysis = analyzeMarket({
      symbol: 'ETHUSDT',
      timeframe: '15m',
      candles,
      source: 'simulated',
      brain: initial,
    })!;
    const sig = createSignalFromAnalysis({
      analysis,
      sideOverride: 'LONG',
      balanceUsdt: 1000,
      risk,
      executionMode: 'paper',
      nowMs: 1_000_000,
    });
    sig.regime = 'RANGING';
    sig.factorScores = {
      ema_trend: 0.95, // strongly pushed LONG (wrong)
      mtf_alignment: 0.0,
      macd_momentum: 0.0,
      rsi_stoch: -0.9, // strongly warned SHORT (right)
      divergence: 0.0,
      volatility_bands: 0.0,
      volume_flow: 0.0,
      market_structure: 0.0,
      candle_patterns: 0.0,
    };
    sig.status = 'LOSS';
    sig.rMultiple = -1.0;
    sig.totalPnlUsdt = -15;
    sig.closedAt = 1_000_000 + 10 * 60_000; // rapid 10m stop-out

    const { brain: updated, lesson } = learnFromClosedSignal(initial, sig);
    expect(updated.generation).toBe(2);
    expect(updated.losses).toBe(1);
    expect(updated.weights.RANGING.ema_trend).toBeLessThan(initial.weights.RANGING.ema_trend);
    expect(updated.weights.RANGING.rsi_stoch).toBeGreaterThan(initial.weights.RANGING.rsi_stoch);
    expect(updated.slAtrMultiplier).toBeGreaterThan(initial.slAtrMultiplier);
    expect(lesson.topWrongFactor).toBe('ema_trend');
    expect(lesson.topCorrectFactor).toBe('rsi_stoch');

    // Verify mean weight stays normalized close to 1.0
    const avg = ALL_FACTORS.reduce((s, f) => s + updated.weights.RANGING[f], 0) / ALL_FACTORS.length;
    expect(avg).toBeCloseTo(1.0, 1);
  });

  it('tightens adaptiveConfidenceBoost after a losing streak', () => {
    let brain = createInitialBrain();
    const risk = createDefaultSettings().risk;
    const candles = makeTrendCandles(160, 100, 0.002);
    const analysis = analyzeMarket({
      symbol: 'SOLUSDT',
      timeframe: '15m',
      candles,
      source: 'simulated',
      brain,
    })!;
    for (let i = 0; i < 8; i++) {
      const sig = createSignalFromAnalysis({
        analysis,
        sideOverride: 'LONG',
        balanceUsdt: 1000,
        risk,
        executionMode: 'paper',
      });
      sig.status = 'LOSS';
      sig.rMultiple = -1;
      sig.totalPnlUsdt = -15;
      brain = learnFromClosedSignal(brain, sig).brain;
    }
    expect(brain.adaptiveConfidenceBoost).toBeGreaterThan(0);
    expect(brain.currentStreak).toBe(-8);
  });
});

describe('Signal Lifecycle Tracker', () => {
  it('moves SL to breakeven on TP1 and closes full WIN on TP3', () => {
    const brain = createInitialBrain();
    const risk = { ...createDefaultSettings().risk, slippagePct: 0, feeRatePct: 0.05, moveSlToBreakevenOnTp1: true };
    const candles = makeTrendCandles(160, 100, 0.003);
    const analysis = analyzeMarket({
      symbol: 'SOLUSDT',
      timeframe: '15m',
      candles,
      source: 'simulated',
      brain,
    })!;
    const sig = createSignalFromAnalysis({
      analysis: { ...analysis, entry: 100, stopLoss: 95, takeProfits: [106, 112, 118] },
      sideOverride: 'LONG',
      balanceUsdt: 1000,
      risk,
      executionMode: 'paper',
    });

    // Bar hits TP1 only
    const step1 = evaluateSignalStep(sig, { high: 107, low: 99, close: 105 }, risk);
    expect(step1.justHitTp).toBe(1);
    expect(step1.justClosed).toBe(false);
    expect(step1.signal.status).toBe('TP1_HIT');
    expect(step1.signal.movedToBreakeven).toBe(true);
    expect(step1.signal.currentStopLoss).toBeGreaterThan(100);

    // Bar hits TP2 and TP3
    const step2 = evaluateSignalStep(step1.signal, { high: 120, low: 105, close: 119 }, risk);
    expect(step2.justClosed).toBe(true);
    expect(step2.signal.status).toBe('WIN');
    expect(step2.signal.totalPnlUsdt).toBeGreaterThan(0);
  });

  it('conservatively checks SL before TP when both lie inside one candle', () => {
    const brain = createInitialBrain();
    const risk = { ...createDefaultSettings().risk, slippagePct: 0, feeRatePct: 0 };
    const candles = makeTrendCandles(160, 100, 0.003);
    const analysis = analyzeMarket({
      symbol: 'SOLUSDT',
      timeframe: '15m',
      candles,
      source: 'simulated',
      brain,
    })!;
    const sig = createSignalFromAnalysis({
      analysis: { ...analysis, entry: 100, stopLoss: 95, takeProfits: [106, 112, 118] },
      sideOverride: 'LONG',
      balanceUsdt: 1000,
      risk,
      executionMode: 'paper',
    });

    const step = evaluateSignalStep(sig, { high: 120, low: 94, close: 110 }, risk);
    expect(step.justClosed).toBe(true);
    expect(step.signal.status).toBe('LOSS');
    expect(step.signal.rMultiple).toBeCloseTo(-1, 1);

    // Manual close sanity
    const closed = closeSignalManually(sig, 103, risk);
    expect(closed.signal.status).toBe('WIN');
  });
});

describe('Multilingual Signal Parser & Gatekeeper', () => {
  it('parses Persian signal with Persian numerals and range entry', () => {
    const text = `🟢 سیگنال اتریوم (لانگ)
اهرم: ۵x
ورود: ۳۴۰۰ تا ۳۴۲۵
تارگت ۱: ۳۴۹۰
تارگت ۲: ۳۵۶۰
تارگت ۳: ۳۶۵۰
حد ضرر: ۳۳۳۰`;
    const parsed = parseChannelSignal(text, 'VIP تست', 'telegram');
    expect(parsed).not.toBeNull();
    expect(parsed!.symbol).toBe('ETHUSDT');
    expect(parsed!.side).toBe('LONG');
    expect(parsed!.leverage).toBe(5);
    expect(parsed!.entryRange).toEqual([3400, 3425]);
    expect(parsed!.entry).toBeCloseTo(3412.5, 2);
    expect(parsed!.stopLoss).toBe(3330);
    expect(parsed!.takeProfits).toEqual([3490, 3560, 3650]);
  });

  it('parses English multiline and single-line signals', () => {
    const sol = parseChannelSignal(
      `#SOL/USDT SHORT 🔴\nLeverage: 4x\nEntry: Market\nTP1: 193.5\nTP2: 188.0\nSL: 204.2`,
      'Alpha'
    );
    expect(sol!.symbol).toBe('SOLUSDT');
    expect(sol!.side).toBe('SHORT');
    expect(sol!.isMarket).toBe(true);
    expect(sol!.stopLoss).toBe(204.2);
    expect(sol!.takeProfits).toEqual([193.5, 188.0]);

    const btc = parseChannelSignal('$BTCUSDT LONG Entry: 96,200 SL: 94,800 TP1: 97,800 TP2: 99,500');
    expect(btc!.symbol).toBe('BTCUSDT');
    expect(btc!.entry).toBe(96200);
    expect(btc!.stopLoss).toBe(94800);
    expect(btc!.takeProfits).toEqual([97800, 99500]);

    const swap = parseChannelSignal('BTC-SWAP-USDT LONG Entry 95000 SL 94000 TP1 97000');
    expect(swap!.symbol).toBe('BTCUSDT');

    expect(parseChannelSignal('سلام بچه‌ها امروز بازار چطوره؟')).toBeNull();
  });

  it('rejects channel signal with inverted stop loss', () => {
    const bad = parseChannelSignal('#ETH/USDT LONG Entry: 3400 SL: 3500 TP1: 3600')!;
    const verdict = verifyChannelSignal(bad, null, 3400);
    expect(verdict.verdict).toBe('REJECT');
  });
});

describe('Walk-Forward Backtester & Safety Gate', () => {
  it('runs backtest and updates brain only when online learning is enabled', () => {
    const brain = createInitialBrain();
    const risk = createDefaultSettings().risk;
    const btc = getSimulatedCandles('BTCUSDT', '15m', 220);
    const eth = getSimulatedCandles('ETHUSDT', '15m', 220);

    const noLearn = runWalkForwardBacktest({
      candlesBySymbol: { BTCUSDT: btc, ETHUSDT: eth },
      timeframe: '15m',
      initialBrain: brain,
      risk,
      initialBalance: 1000,
      enableOnlineLearning: false,
      stepBars: 3,
    });
    expect(noLearn.trainedBrain.generation).toBe(brain.generation);

    const withLearn = runWalkForwardBacktest({
      candlesBySymbol: { BTCUSDT: btc, ETHUSDT: eth },
      timeframe: '15m',
      initialBrain: brain,
      risk,
      initialBalance: 1000,
      enableOnlineLearning: true,
      stepBars: 3,
    });
    expect(withLearn.report.totalTrades).toBeGreaterThan(0);
    expect(withLearn.trainedBrain.generation).toBeGreaterThan(brain.generation);
  });

  it('enforces pre-trade safety checks', () => {
    const risk = createDefaultSettings().risk;
    expect(
      validatePreTradeSafety({
        side: 'LONG',
        entry: 100,
        stopLoss: 95,
        takeProfits: [110],
        openCount: 0,
        dailyLossPct: 6,
        risk,
        marketType: 'futures',
        isLive: true,
      }).allowed
    ).toBe(false);

    expect(
      validatePreTradeSafety({
        side: 'SHORT',
        entry: 100,
        stopLoss: 105,
        takeProfits: [90],
        openCount: 0,
        dailyLossPct: 0,
        risk,
        marketType: 'spot',
        isLive: true,
      }).allowed
    ).toBe(false);
  });

  it('formats negative USDT and Persian digits accurately', () => {
    expect(formatUsdt(-12.5)).toBe('-$12.50');
    expect(formatUsdt(-12.5, true)).toBe('-$12.50');
    expect(formatUsdt(12.5, true)).toBe('+$12.50');
    expect(toPersianDigitsNormalized('۱۲۳.۴۵ و ٦٧٨')).toBe('123.45 و 678');
  });
});
