import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  adx,
  atr,
  bollingerBands,
  computeIchimoku,
  cumulativeVolumeDelta,
  ema,
  keltnerChannels,
  macd,
  rsi,
  sma,
  supertrend,
  volumeProfilePoc,
} from '../indicators';
import {
  analyzeCandlePatterns,
  analyzeFibonacciConfluence,
  analyzeLiquiditySweep,
  analyzeMarketStructure,
} from '../structure';
import { analyzeMarket, getMacroTimeframe, gradeRank } from '../analyzer';
import { ALL_FACTORS, ALL_REGIMES, createInitialBrain, learnFromClosedSignal, migrateBrain } from '../learner';
import {
  closeSignalManually,
  createSignalFromAnalysis,
  evaluateSignalStep,
} from '../tracker';
import { parseChannelSignal, verifyChannelSignal } from '../signalParser';
import { runWalkForwardBacktest } from '../backtester';
import { validatePreTradeSafety } from '../../services/exchanges';
import {
  clearExchangeCooldowns,
  fetchCandles,
  getSimulatedCandles,
  normalizeUserSymbolInput,
} from '../../services/marketData';
import * as httpMod from '../../services/http';
import { BALE_PACKAGE_ID, createDefaultSettings, DEFAULT_ALLOWED_PACKAGES } from '../../services/storage';
import { pollBaleUpdates, testBaleBot } from '../../services/telegram';
import { formatPrice, formatUsdt, priceDecimals, toPersianDigitsNormalized } from '../../utils/format';
import type { Candle } from '../../types/trading';

afterEach(() => {
  vi.restoreAllMocks();
  clearExchangeCooldowns();
});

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

describe('12-Factor AI Analyzer', () => {
  it('produces valid LONG analysis with 12 factors, grade, and consistent SL/TP geometry on uptrend', () => {
    const brain = createInitialBrain();
    const candles = makeTrendCandles(200, 3000, 0.003);
    const res = analyzeMarket({
      symbol: 'ETHUSDT',
      timeframe: '15m',
      candles,
      htfCandles: candles,
      macroCandles: candles,
      source: 'simulated',
      brain,
      minConfidence: 55,
      minRiskReward: 1.2,
    });
    expect(res).not.toBeNull();
    expect(res!.factors).toHaveLength(16);
    expect(res!.macroTimeframe).toBe(getMacroTimeframe('15m'));
    expect(['A+', 'A', 'B', 'C']).toContain(res!.grade);
    expect(gradeRank('A+')).toBeGreaterThan(gradeRank('A'));
    expect(gradeRank('A')).toBeGreaterThan(gradeRank('B'));
    expect(res!.rawScore).toBeGreaterThan(0.15);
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
      macroCandles: candles,
      source: 'simulated',
      brain,
    });
    expect(res).not.toBeNull();
    expect(res!.factors).toHaveLength(16);
    expect(res!.rawScore).toBeLessThan(-0.15);
    expect(res!.stopLoss).toBeGreaterThan(res!.entry);
    expect(res!.takeProfits[0]).toBeLessThan(res!.entry);
  });

  it('computes Ichimoku, Keltner, CVD, POC, liquidity sweep, and Fibonacci confluence without NaN', () => {
    const candles = makeTrendCandles(160, 100, 0.0025);
    const ichi = computeIchimoku(candles);
    expect(Number.isFinite(ichi.tenkan)).toBe(true);
    expect(Number.isFinite(ichi.kijun)).toBe(true);
    const kc = keltnerChannels(candles);
    expect(kc.upper[159]!).toBeGreaterThan(kc.lower[159]!);
    const cvd = cumulativeVolumeDelta(candles);
    expect(cvd).toHaveLength(160);
    expect(Number.isFinite(cvd[159])).toBe(true);
    const vp = volumeProfilePoc(candles);
    expect(vp.poc).toBeGreaterThan(0);
    expect(vp.vah).toBeGreaterThanOrEqual(vp.poc);
    expect(vp.poc).toBeGreaterThanOrEqual(vp.val);
    const atrVal = atr(candles, 14)[159] ?? 1;
    const sweep = analyzeLiquiditySweep(candles, atrVal, 1500);
    expect(sweep.score).toBeGreaterThanOrEqual(-1);
    expect(sweep.score).toBeLessThanOrEqual(1);
    const fib = analyzeFibonacciConfluence(candles, atrVal);
    expect(fib.score).toBeGreaterThanOrEqual(-1);
    expect(fib.score).toBeLessThanOrEqual(1);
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
    expect(updated.regimeStats.RANGING.losses).toBe(1);
    expect(updated.symbolStats.ETHUSDT.losses).toBe(1);
    expect(lesson.topWrongFactor).toBe('ema_trend');
    expect(lesson.topCorrectFactor).toBe('rsi_stoch');

    // Verify mean weight stays normalized close to 1.0
    const avg = ALL_FACTORS.reduce((s, f) => s + updated.weights.RANGING[f], 0) / ALL_FACTORS.length;
    expect(avg).toBeCloseTo(1.0, 1);
  });

  it('migrates legacy v1 9-factor brain safely into normalized 12-factor v2 brain', () => {
    const legacy = {
      version: 1,
      generation: 14,
      wins: 9,
      losses: 4,
      totalLearned: 13,
      weights: {
        TRENDING_UP: { ema_trend: 1.5, rsi_stoch: 0.6 },
      },
    } as unknown as Parameters<typeof migrateBrain>[0];
    const migrated = migrateBrain(legacy);
    expect(migrated.version).toBeGreaterThanOrEqual(2);
    expect(migrated.generation).toBe(14);
    expect(ALL_FACTORS).toHaveLength(16);
    for (const r of ALL_REGIMES) {
      for (const f of ALL_FACTORS) {
        expect(Number.isFinite(migrated.weights[r][f])).toBe(true);
        expect(migrated.weights[r][f]).toBeGreaterThan(0);
      }
      const mean = ALL_FACTORS.reduce((s, f) => s + migrated.weights[r][f], 0) / ALL_FACTORS.length;
      expect(mean).toBeCloseTo(1.0, 1);
    }
    expect(migrated.regimeStats).toBeDefined();
    expect(migrated.symbolStats).toBeDefined();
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

  it('parses Bale Persian signal with multiline entry/SL, Arabic yeh/kaf, and Persian decimal separator', () => {
    const text = `🟢 سيگنال فلوکی (خريد)
لوريج: ۴x
نقطه ورود:
۰٫۰۰۰۱۸ تا ۰٫۰۰۰۱۹
هدف ۱: ۰٫۰۰۰۲۱
هدف ۲: ۰٫۰۰۰۲۴
استاپ لاس:
۰٫۰۰۰۱۶۵`;
    const parsed = parseChannelSignal(text, 'کانال سیگنال بله', 'bale');
    expect(parsed).not.toBeNull();
    expect(parsed!.source).toBe('bale');
    expect(parsed!.symbol).toBe('FLOKIUSDT');
    expect(parsed!.side).toBe('LONG');
    expect(parsed!.leverage).toBe(4);
    expect(parsed!.entryRange).toEqual([0.00018, 0.00019]);
    expect(parsed!.stopLoss).toBeCloseTo(0.000165, 8);
    expect(parsed!.takeProfits).toEqual([0.00021, 0.00024]);
  });

  it('supports Bale Messenger package id and Bale Bot API (tapi.bale.ai)', async () => {
    expect(BALE_PACKAGE_ID).toBe('ir.nasim');
    expect(DEFAULT_ALLOWED_PACKAGES).toContain('ir.nasim');
    const defaults = createDefaultSettings();
    expect(defaults.bale).toEqual({ enabled: false, botToken: '', channelFilter: '', lastUpdateId: 0 });
    expect(defaults.notificationListener.allowedPackages).toContain('ir.nasim');

    const spy = vi.spyOn(httpMod, 'httpRequest').mockImplementation(async ({ url }) => {
      if (url.includes('/getMe')) {
        return { ok: true, status: 200, data: { ok: true, result: { username: 'fort_bale_bot' } } };
      }
      if (url.includes('/getUpdates')) {
        return {
          ok: true,
          status: 200,
          data: {
            ok: true,
            result: [
              {
                update_id: 41,
                channel_post: {
                  text: '#ETHUSDT LONG Entry: 3400 SL: 3300 TP1: 3550',
                  date: 1700000000,
                  chat: { id: 9988, title: 'كانال ويپ بله' },
                },
              },
              {
                update_id: 42,
                channel_post: {
                  text: 'BTCUSDT LONG Entry: 95000 SL: 94000 TP1: 97000',
                  date: 1700000010,
                  chat: { id: 7777, title: 'کانال دیگر' },
                },
              },
            ],
          },
        };
      }
      return { ok: false, status: 404, data: {} };
    });

    const resolveSpy = vi.spyOn(httpMod, 'resolveEndpoint');
    const testRes = await testBaleBot('bot123456:ABCDEF_ghij1234');
    expect(testRes.ok).toBe(true);
    expect(testRes.username).toBe('fort_bale_bot');
    expect(resolveSpy).toHaveBeenCalledWith('https://tapi.bale.ai', '/proxy/bale', '/bot123456:ABCDEF_ghij1234/getMe');
    expect(spy.mock.calls[0][0].url).toContain('/bot123456:ABCDEF_ghij1234/getMe');

    const pollRes = await pollBaleUpdates({
      botToken: '123456:ABCDEF_ghij1234',
      offset: 0,
      channelFilter: 'کانال ویپ',
    });
    const pollUrl = spy.mock.calls[1][0].url;
    expect(pollUrl).toContain('/bot123456:ABCDEF_ghij1234/getUpdates');
    expect(pollUrl).not.toContain('allowed_updates');
    expect(resolveSpy.mock.calls[1][0]).toBe('https://tapi.bale.ai');
    expect(pollRes.nextOffset).toBe(43);
    expect(pollRes.messages).toHaveLength(1);
    expect(pollRes.messages[0].chatTitle).toBe('كانال ويپ بله');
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
    // Paper mode bypassDemoLimits allows opening all signals without maxOpenTrades / dailyLoss cap
    expect(
      validatePreTradeSafety({
        side: 'LONG',
        entry: 100,
        stopLoss: 95,
        takeProfits: [110],
        openCount: 15,
        dailyLossPct: 20,
        risk,
        marketType: 'futures',
        isLive: false,
        bypassDemoLimits: true,
      }).allowed
    ).toBe(true);

    // Live mode MUST NEVER bypass daily loss limit even if bypassDemoLimits is passed true
    expect(
      validatePreTradeSafety({
        side: 'LONG',
        entry: 100,
        stopLoss: 95,
        takeProfits: [110],
        openCount: 15,
        dailyLossPct: 20,
        risk,
        marketType: 'futures',
        isLive: true,
        bypassDemoLimits: true,
      }).allowed
    ).toBe(false);
  });

  it('formats negative USDT, micro-cap prices up to 9 decimals, and Persian digits accurately', () => {
    expect(formatUsdt(-12.5)).toBe('-$12.50');
    expect(formatUsdt(-12.5, true)).toBe('-$12.50');
    expect(formatUsdt(12.5, true)).toBe('+$12.50');
    expect(priceDecimals(96500)).toBe(2);
    expect(priceDecimals(0.00001842)).toBe(8);
    expect(priceDecimals(0.000000842)).toBe(9);
    expect(formatPrice(0.00001842)).toBe('0.00001842');
    expect(toPersianDigitsNormalized('۱۲۳.۴۵ و ٦٧٨')).toBe('123.45 و 678');
  });

  it('normalizes user coin symbols (English, Toobit/OKX swap, Persian)', () => {
    expect(normalizeUserSymbolInput('pepe')).toBe('PEPEUSDT');
    expect(normalizeUserSymbolInput('#AVAX/USDT')).toBe('AVAXUSDT');
    expect(normalizeUserSymbolInput('BTC-SWAP-USDT')).toBe('BTCUSDT');
    expect(normalizeUserSymbolInput('ETH-USDT-SWAP')).toBe('ETHUSDT');
    expect(normalizeUserSymbolInput('SOLUSDT.P')).toBe('SOLUSDT');
    expect(normalizeUserSymbolInput('بیت کوین')).toBe('BTCUSDT');
  });

  it('returns simulated candles only when mode is simulated and never fakes live prices on failure', async () => {
    const sim = await fetchCandles({ symbol: 'BTCUSDT', timeframe: '15m', mode: 'simulated', limit: 60 });
    expect(sim.source).toBe('simulated');
    expect(sim.candles).toHaveLength(60);

    vi.spyOn(httpMod, 'httpRequest').mockRejectedValue(new Error('network down'));
    const live = await fetchCandles({ symbol: 'NEWCOINUSDT', timeframe: '15m', mode: 'auto', limit: 60 });
    expect(live.source).toBeNull();
    expect(live.candles).toHaveLength(0);
    expect(live.errorFa).toBeTruthy();
  });

  it('scales Toobit 1000PEPE-SWAP-USDT futures candles and patches exact Toobit ticker field p', async () => {
    const klineRows = Array.from({ length: 120 }, (_, i) => [
      (1_700_000_000 + i * 900) * 1000,
      '0.0180',
      '0.0185',
      '0.0178',
      '0.0182',
      '1000',
    ]);
    vi.spyOn(httpMod, 'httpRequest').mockImplementation(async ({ url }) => {
      if (url.includes('symbol=PEPE-SWAP-USDT') && url.includes('klines')) {
        return { ok: false, status: 400, data: { code: -1121, msg: 'Invalid symbol' } };
      }
      if (url.includes('symbol=1000PEPE-SWAP-USDT') && url.includes('klines')) {
        return { ok: true, status: 200, data: klineRows };
      }
      if (url.includes('ticker/price')) {
        // Simulates Toobit spot/contract returning raw 1000x price (must be ignored by 15% guard on scaled PEPE)
        return { ok: true, status: 200, data: { s: 'PEPE-SWAP-USDT', p: '0.0183' } };
      }
      return { ok: false, status: 404, data: {} };
    });

    const pepe = await fetchCandles({
      symbol: 'PEPEUSDT',
      timeframe: '15m',
      mode: 'toobit',
      preferredExchange: 'toobit',
      marketType: 'futures',
      limit: 120,
      ignoreCooldown: true,
    });
    expect(pepe.source).toBe('toobit');
    expect(pepe.marketTypeUsed).toBe('futures');
    expect(pepe.candles[pepe.candles.length - 1].close).toBeCloseTo(0.0000182, 9);

    // And for BTCUSDT, Toobit exact ticker `p` within 15% patches the latest close
    vi.spyOn(httpMod, 'httpRequest').mockImplementation(async ({ url }) => {
      if (url.includes('klines')) {
        return {
          ok: true,
          status: 200,
          data: Array.from({ length: 120 }, (_, i) => [
            (1_700_000_000 + i * 900) * 1000,
            '95000',
            '95200',
            '94900',
            '95100',
            '50',
          ]),
        };
      }
      if (url.includes('ticker/price')) {
        return { ok: true, status: 200, data: [{ s: 'BTC-SWAP-USDT', p: '95420.5' }] };
      }
      return { ok: false, status: 404, data: {} };
    });
    const btc = await fetchCandles({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      mode: 'toobit',
      preferredExchange: 'toobit',
      marketType: 'futures',
      limit: 120,
      ignoreCooldown: true,
    });
    expect(btc.candles[btc.candles.length - 1].close).toBeCloseTo(95420.5, 2);
  });
});

describe('Fort APEX v1.3 Engine (16-factor physics, shadow learning & v4 migration)', () => {
  it('distinguishes persistent trending vs mean-reverting Hurst exponent and computes entropy/GK/archetypes', async () => {
    const {
      computeHurstExponent,
      computePermutationEntropy,
      computeGarmanKlassVolPct,
      classifyCoinArchetype,
      analyzeTradingSession,
      computeCrossAssetContext,
    } = await import('../apexMicrostructure');

    // Strong persistent upward trend
    const trendCloses = Array.from({ length: 120 }, (_, i) => 100 * Math.exp(i * 0.008));
    // Oscillating anti-persistent mean-reverting series
    const mrCloses = Array.from({ length: 120 }, (_, i) => 100 + (i % 2 === 0 ? 4 : -4));

    expect(computeHurstExponent(trendCloses)).toBeGreaterThan(0.55);
    expect(computeHurstExponent(mrCloses)).toBeLessThan(0.45);
    expect(computePermutationEntropy(trendCloses)).toBeLessThan(0.25);

    const sampleCandles = Array.from({ length: 40 }, (_, i) => ({
      time: 1_700_000_000 + i * 900,
      open: 100,
      high: 102,
      low: 98,
      close: 100.5,
      volume: 1000,
    }));
    expect(computeGarmanKlassVolPct(sampleCandles, 20)).toBeGreaterThan(1.5);
    expect(classifyCoinArchetype('BTCUSDT', sampleCandles)).toBe('MAJOR');
    expect(classifyCoinArchetype('PEPEUSDT', sampleCandles)).toBe('MEME_MICRO');
    expect(classifyCoinArchetype('SOLUSDT', sampleCandles)).toBe('LARGE_ALT');

    // Wednesday 14:30 UTC -> NY/London Overlap; Sunday -> Weekend
    expect(analyzeTradingSession(Date.UTC(2026, 11, 16, 14, 30)).session).toBe('NY_LONDON_OVERLAP');
    expect(analyzeTradingSession(Date.UTC(2026, 11, 20, 14, 30)).isWeekend).toBe(true);

    // Cross-asset asymmetric beta (drops harder than BTC)
    const btcC = Array.from({ length: 50 }, (_, i) => ({
      time: 1_700_000_000 + i * 900,
      open: 100,
      high: 101,
      low: 99,
      close: 100 * Math.pow(i % 2 === 0 ? 1.01 : 0.99, Math.floor(i / 2) + 1),
      volume: 100,
    }));
    const altC = btcC.map((c, i) => ({
      ...c,
      close: 10 * (1 + ((c.close - 100) / 100) * (c.close < (btcC[i - 1]?.close ?? 100) ? 1.6 : 0.7)),
    }));
    const xa = computeCrossAssetContext({ symbol: 'ALTUSDT', candles: altC, btcCandles: btcC });
    expect(xa.ready).toBe(true);
    expect(xa.btcCorr).toBeGreaterThan(0.5);
  });

  it('migrates v2 12-factor brain to v3 16-factor brain and learns from shadow setups without altering real wins/losses', async () => {
    const {
      ALL_FACTORS,
      createInitialBrain,
      enqueueShadowSetup,
      evaluateShadowSetups,
      learnFromClosedSignal,
      migrateBrain,
    } = await import('../learner');
    const { analyzeMarket } = await import('../analyzer');

    expect(ALL_FACTORS.length).toBe(16);
    const v2Raw = {
      version: 2,
      generation: 9,
      totalLearned: 8,
      wins: 5,
      losses: 3,
      weights: { TRENDING_UP: { ema_trend: 1.8 } },
    } as never;
    const migrated = migrateBrain(v2Raw);
    expect(migrated.version).toBe(3);
    expect(migrated.wins).toBe(5);
    expect(migrated.weights.TRENDING_UP.hurst_entropy).toBeGreaterThan(0.25);
    expect(migrated.gradeStats['A+']).toBeDefined();

    const candles = Array.from({ length: 120 }, (_, i) => {
      const base = 100 + i * 0.6 + Math.sin(i * 0.3) * 1.2;
      return {
        time: 1_700_000_000 + i * 900,
        open: base - 0.3,
        high: base + 1.1,
        low: base - 1.0,
        close: base + 0.4,
        volume: 500 + i * 10,
      };
    });
    const brain = createInitialBrain();
    const analysis = analyzeMarket({
      symbol: 'ETHUSDT',
      timeframe: '15m',
      candles,
      source: 'toobit',
      brain,
      minSignalGrade: 'C',
    });
    expect(analysis).not.toBeNull();
    expect(analysis!.factors.length).toBe(16);
    expect(analysis!.apex?.archetype).toBe('MAJOR');

    const withShadow = enqueueShadowSetup(brain, { ...analysis!, candidateSide: 'LONG', rawScore: 0.3 }, 1_000_000);
    expect(withShadow.shadowSetups.length).toBe(1);
    const targetPx = withShadow.shadowSetups[0].target;
    const res = evaluateShadowSetups(
      withShadow,
      { ETHUSDT: { high: targetPx * 1.05, low: analysis!.entry, close: targetPx * 1.02 } },
      1_060_000
    );
    expect(res.resolvedCount).toBe(1);
    expect(res.missedWins).toBe(1);
    expect(res.brain.shadowStats.wouldWin).toBe(1);
    // Real brain win/loss counters remain strictly untouched by shadow learning!
    expect(res.brain.wins).toBe(0);
    expect(res.brain.losses).toBe(0);

    // Real AI signal updates gradeStats & archetypeStats
    const { brain: afterReal } = learnFromClosedSignal(brain, {
      id: 't1',
      symbol: 'ETHUSDT',
      timeframe: '15m',
      side: 'LONG',
      grade: 'C',
      archetype: 'MAJOR',
      session: 'NY_LONDON_OVERLAP',
      source: 'ai',
      status: 'WIN',
      createdAt: 1,
      entry: 100,
      fillPrice: 100,
      initialStopLoss: 98,
      currentStopLoss: 100,
      movedToBreakeven: true,
      takeProfits: [103],
      hitTPIndices: [0],
      currentPrice: 103,
      highestPrice: 103,
      lowestPrice: 99,
      mfeR: 1.5,
      maeR: 0.5,
      leverage: 3,
      marginUsdt: 100,
      notionalUsdt: 300,
      quantity: 3,
      riskUsdt: 10,
      remainingRatio: 0,
      realizedPnlUsdt: 15,
      unrealizedPnlUsdt: 0,
      totalPnlUsdt: 15,
      pnlPctOnMargin: 15,
      rMultiple: 1.5,
      feesPaidUsdt: 0.2,
      confidence: 52,
      rawScore: 0.25,
      regime: 'TRENDING_UP',
      factorScores: { hurst_entropy: 0.8 },
      executionMode: 'paper',
      learned: false,
      reasonsFa: [],
    });
    expect(afterReal.gradeStats.C.wins).toBe(1);
    expect(afterReal.archetypeStats.MAJOR.wins).toBe(1);
  });

  it('recovers from inverted SL in paper channel signals and respects v4 default settings', async () => {
    const { createDefaultSettings, CURRENT_SETTINGS_VERSION } = await import('../../services/storage');
    const { createSignalFromChannel } = await import('../tracker');
    const defaults = createDefaultSettings();
    expect(CURRENT_SETTINGS_VERSION).toBe(4);
    expect(defaults.paperTradeSource).toBe('both');
    expect(defaults.liveTradeSource).toBe('off');
    expect(defaults.risk.channelOpenAllWithoutFilter).toBe(true);
    expect(defaults.risk.paperOpenLowScore).toBe(true);

    const chSig = createSignalFromChannel({
      parsed: {
        symbol: 'ETHUSDT',
        side: 'LONG',
        entry: 3000,
        entryRange: null,
        isMarket: false,
        stopLoss: 3200, // inverted typo from a channel!
        takeProfits: [3150],
        leverage: 3,
        channelName: 'کانال بله',
        source: 'bale',
        rawText: 'ETH LONG',
        confidence: 0.9,
        receivedAt: Date.now(),
      },
      marketPrice: 3000,
      timeframe: '15m',
      balanceUsdt: 1000,
      risk: defaults.risk,
      executionMode: 'paper',
    });
    expect(chSig.initialStopLoss).toBeLessThan(chSig.entry);
  });
});
