import type {
  ApexMetrics,
  Candle,
  CoinArchetype,
  CrossAssetContext,
  DerivativesSnapshot,
  FactorId,
  FuturesQuadrant,
  OrderBookSnapshot,
  TradingSessionId,
} from '../types/trading';
import { clamp } from '../utils/format';

export const ARCHETYPE_LABEL_FA: Record<CoinArchetype, string> = {
  MAJOR: 'ارز اصلی (Major)',
  LARGE_ALT: 'آلت‌کوین بزرگ (L1/Cap)',
  MID_ALT: 'آلت‌کوین میانی',
  MEME_MICRO: 'میم‌کوین / پرنوسان',
};

export const SESSION_LABEL_FA: Record<TradingSessionId, string> = {
  ASIA: 'سشن آسیا (آرام/رنج)',
  LONDON_OPEN: 'بازگشایی لندن (شکار نقدینگی)',
  LONDON: 'سشن لندن',
  NY_LONDON_OVERLAP: 'هم‌پوشانی لندن–نیویورک (اوج نقدینگی)',
  NEW_YORK: 'سشن نیویورک',
  DEAD_ZONE: 'انتهای نیویورک (کم‌حجم)',
  WEEKEND: 'آخر هفته (نقدینگی کم)',
};

export const QUADRANT_LABEL_FA: Record<FuturesQuadrant, string> = {
  LONG_BUILDUP: 'ورود پول تازه لانگ (سالم)',
  SHORT_COVERING: 'بستن شورت / اسکوئیز (شکننده)',
  SHORT_BUILDUP: 'ورود پول تازه شورت (نزولی)',
  LONG_LIQUIDATION: 'لیکوئید لانگ / تسلیم (احتمال کف)',
  NEUTRAL: 'موقعیت‌گیری خنثی',
};

const MAJOR_BASES = new Set(['BTC', 'ETH']);
const LARGE_ALT_BASES = new Set([
  'SOL', 'BNB', 'XRP', 'ADA', 'TON', 'TRX', 'LTC', 'LINK', 'AVAX',
  'DOT', 'BCH', 'XLM', 'UNI', 'AAVE', 'ATOM', 'NEAR', 'SUI', 'APT', 'ETC', 'HBAR', 'FIL', 'ARB', 'OP', 'INJ',
]);
const MEME_BASES = new Set([
  'DOGE', 'SHIB', 'PEPE', 'FLOKI', 'BONK', 'WIF', 'NOT', 'BOME', 'DOGS', 'HMSTR',
  'MEME', 'POPCAT', 'NEIRO', 'TURBO', 'PNUT', 'TRUMP', 'BABYDOGE', 'PENGU',
]);

export function classifyCoinArchetype(symbol: string, candles: Candle[]): CoinArchetype {
  const base = symbol.toUpperCase().replace(/USDT$/, '').replace(/^1000/, '');
  if (MAJOR_BASES.has(base)) return 'MAJOR';
  if (MEME_BASES.has(base) || symbol.toUpperCase().startsWith('1000')) return 'MEME_MICRO';
  if (LARGE_ALT_BASES.has(base)) return 'LARGE_ALT';

  // Auto-detect micro-cap/meme-like behavior from price and realized range volatility
  if (candles.length >= 20) {
    const last = candles[candles.length - 1].close;
    let avgRangePct = 0;
    for (let i = candles.length - 20; i < candles.length; i++) {
      avgRangePct += (candles[i].high - candles[i].low) / Math.max(candles[i].close, 1e-12);
    }
    avgRangePct /= 20;
    if (last < 0.01 && avgRangePct > 0.028) return 'MEME_MICRO';
  }
  return 'MID_ALT';
}

/**
 * Behavioral weight multiplier per coin archetype based on empirical crypto microstructure:
 * - Majors react cleanly to MTF, macro, orderbook, and derivatives positioning.
 * - Meme coins exhibit extreme right-skew & stop-hunts, rewarding sweep/volume/squeeze over slow cloud signals.
 */
export function getArchetypeFactorMult(archetype: CoinArchetype, factor: FactorId): number {
  if (archetype === 'MAJOR') {
    if (factor === 'mtf_alignment' || factor === 'derivatives_pressure' || factor === 'orderbook_flow') return 1.15;
    if (factor === 'hurst_entropy') return 1.1;
    return 1.0;
  }
  if (archetype === 'MEME_MICRO') {
    if (factor === 'liquidity_sweep' || factor === 'volume_flow' || factor === 'volatility_bands') return 1.18;
    if (factor === 'derivatives_pressure' || factor === 'cross_asset_alpha') return 1.12;
    if (factor === 'ichimoku_cloud' || factor === 'fib_confluence') return 0.85;
    return 1.0;
  }
  if (archetype === 'LARGE_ALT') {
    if (factor === 'cross_asset_alpha' || factor === 'mtf_alignment') return 1.12;
    return 1.0;
  }
  return factor === 'cross_asset_alpha' || factor === 'liquidity_sweep' ? 1.08 : 1.0;
}

/**
 * Rolling Hurst Exponent via log-lag standard deviation regression (Var(lag) ~ lag^(2H)).
 * H > 0.55 => persistent/trending, H < 0.45 => anti-persistent/mean-reverting, ~0.50 => random walk.
 */
export function computeHurstExponent(closes: number[], window = 100): number {
  const n = Math.min(closes.length, window);
  if (n < 32) return 0.5;
  const slice = closes.slice(closes.length - n).map((c) => Math.log(Math.max(c, 1e-12)));
  const lags = [2, 3, 5, 8, 12, 16, 20].filter((l) => l < n / 2);
  if (lags.length < 3) return 0.5;

  const xs: number[] = [];
  const ys: number[] = [];
  for (const lag of lags) {
    let sumSq = 0;
    const count = n - lag;
    for (let i = lag; i < n; i++) {
      const d = slice[i] - slice[i - lag];
      sumSq += d * d;
    }
    // Uncentered second-moment (generalized Hurst, q=2): E[(X_{t+lag} - X_t)^2] ~ lag^(2H)
    // Preserves persistent drift so trending series yield H > 0.55 while random walks yield ~0.50.
    const rms = Math.sqrt(Math.max(sumSq / count, 1e-18));
    xs.push(Math.log(lag));
    ys.push(Math.log(rms));
  }

  const m = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / m;
  const my = ys.reduce((a, b) => a + b, 0) / m;
  let num = 0;
  let den = 0;
  for (let i = 0; i < m; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) * (xs[i] - mx);
  }
  if (den <= 1e-12) return 0.5;
  return Number(clamp(num / den, 0.15, 0.88).toFixed(3));
}

/**
 * Bandt-Pompe Normalized Permutation Entropy (order d = 3, 6 ordinal motifs) in [0, 1].
 * 1.0 = maximally random noise, lower values = structured/predictable local price dynamics.
 */
export function computePermutationEntropy(closes: number[], window = 60): number {
  const n = Math.min(closes.length, window);
  if (n < 18) return 0.85;
  const slice = closes.slice(closes.length - n);
  const counts = new Map<string, number>();
  const total = n - 2;

  for (let i = 0; i < total; i++) {
    const a = slice[i];
    const b = slice[i + 1];
    const c = slice[i + 2];
    const idx = [0, 1, 2];
    const vals = [a, b, c];
    idx.sort((p, q) => vals[p] - vals[q]);
    const key = `${idx[0]}${idx[1]}${idx[2]}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  let entropy = 0;
  for (const cnt of counts.values()) {
    const p = cnt / total;
    if (p > 0) entropy -= p * Math.log(p);
  }
  const maxEntropy = Math.log(6); // d! = 3! = 6
  return Number(clamp(entropy / maxEntropy, 0, 1).toFixed(3));
}

/** Kaufman Efficiency Ratio (0 = pure chop, 1 = straight-line move) */
export function computeKaufmanER(closes: number[], period = 14): number {
  if (closes.length <= period) return 0.3;
  const end = closes.length - 1;
  const net = Math.abs(closes[end] - closes[end - period]);
  let path = 0;
  for (let i = end - period + 1; i <= end; i++) {
    path += Math.abs(closes[i] - closes[i - 1]);
  }
  if (path <= 1e-12) return 0;
  return Number(clamp(net / path, 0, 1).toFixed(3));
}

/** Choppiness Index (0..100): >61.8 = congested/choppy, <38.2 = strong trend */
export function computeChoppinessIndex(candles: Candle[], period = 14): number {
  if (candles.length <= period) return 50;
  const end = candles.length - 1;
  let trSum = 0;
  let highest = -Infinity;
  let lowest = Infinity;
  for (let i = end - period + 1; i <= end; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
    trSum += tr;
    if (c.high > highest) highest = c.high;
    if (c.low < lowest) lowest = c.low;
  }
  const range = highest - lowest;
  if (range <= 1e-12 || trSum <= 1e-12) return 65;
  const chop = (100 * Math.log10(trSum / range)) / Math.log10(period);
  return Number(clamp(chop, 0, 100).toFixed(1));
}

/**
 * Garman-Klass (1980) OHLC range-based volatility estimator (% per bar).
 * Much more statistically efficient than close-to-close standard deviation.
 */
export function computeGarmanKlassVolPct(candles: Candle[], window: number): number {
  const n = Math.min(candles.length, window);
  if (n < 3) return 0.5;
  const coef = 2 * Math.LN2 - 1;
  let sum = 0;
  for (let i = candles.length - n; i < candles.length; i++) {
    const c = candles[i];
    const hl = Math.log(Math.max(c.high, 1e-12) / Math.max(c.low, 1e-12));
    const co = Math.log(Math.max(c.close, 1e-12) / Math.max(c.open, 1e-12));
    sum += Math.max(0, 0.5 * hl * hl - coef * co * co);
  }
  return Number((Math.sqrt(sum / n) * 100).toFixed(3));
}

/**
 * Ornstein-Uhlenbeck-style mean-reversion Z-score and rolling return skewness (captures right-tail fat tails).
 */
export function computeZScoreAndSkew(closes: number[], window = 30): { zScore: number; skewness: number } {
  const n = Math.min(closes.length, window);
  if (n < 10) return { zScore: 0, skewness: 0 };
  const slice = closes.slice(closes.length - n);
  const mean = slice.reduce((a, b) => a + b, 0) / n;
  let varSum = 0;
  for (const v of slice) varSum += (v - mean) * (v - mean);
  const std = Math.sqrt(Math.max(varSum / n, 1e-18));
  const zScore = clamp((slice[n - 1] - mean) / std, -5, 5);

  const rets: number[] = [];
  for (let i = 1; i < n; i++) {
    rets.push(Math.log(Math.max(slice[i], 1e-12) / Math.max(slice[i - 1], 1e-12)));
  }
  const rm = rets.reduce((a, b) => a + b, 0) / rets.length;
  let m2 = 0;
  let m3 = 0;
  for (const r of rets) {
    const d = r - rm;
    m2 += d * d;
    m3 += d * d * d;
  }
  const rStd = Math.sqrt(Math.max(m2 / rets.length, 1e-18));
  const skewness = clamp((m3 / rets.length) / (rStd * rStd * rStd), -4, 4);

  return { zScore: Number(zScore.toFixed(2)), skewness: Number(skewness.toFixed(2)) };
}

/** Bulk-volume VPIN proxy (0..1): higher = stronger one-sided informed / toxic order flow */
export function computeVpinProxy(candles: Candle[], window = 20): { vpin: number; signedFlow: number } {
  const n = Math.min(candles.length, window);
  if (n < 5) return { vpin: 0.25, signedFlow: 0 };
  let absImb = 0;
  let signedImb = 0;
  let totalVol = 0;
  for (let i = candles.length - n; i < candles.length; i++) {
    const c = candles[i];
    const rng = Math.max(c.high - c.low, 1e-12);
    const buyFrac = clamp((c.close - c.low) / rng, 0, 1);
    const delta = c.volume * (2 * buyFrac - 1);
    absImb += Math.abs(delta);
    signedImb += delta;
    totalVol += c.volume;
  }
  if (totalVol <= 1e-12) return { vpin: 0.2, signedFlow: 0 };
  return {
    vpin: Number(clamp(absImb / totalVol, 0, 1).toFixed(3)),
    signedFlow: Number(clamp(signedImb / totalVol, -1, 1).toFixed(3)),
  };
}

/** Anchored VWAP from the highest swing high and lowest swing low in the lookback window */
export function computeAnchoredVwaps(candles: Candle[], lookback = 80): { avwapHigh: number; avwapLow: number } {
  const len = candles.length;
  if (len === 0) return { avwapHigh: 0, avwapLow: 0 };
  const start = Math.max(0, len - lookback);
  let hiIdx = start;
  let loIdx = start;
  for (let i = start; i < len - 1; i++) {
    if (candles[i].high > candles[hiIdx].high) hiIdx = i;
    if (candles[i].low < candles[loIdx].low) loIdx = i;
  }
  const calc = (from: number) => {
    let pv = 0;
    let v = 0;
    for (let i = from; i < len; i++) {
      const tp = (candles[i].high + candles[i].low + candles[i].close) / 3;
      pv += tp * candles[i].volume;
      v += candles[i].volume;
    }
    return v > 0 ? pv / v : candles[len - 1].close;
  };
  return { avwapHigh: calc(hiIdx), avwapLow: calc(loIdx) };
}

/**
 * Classifies crypto intraday session & liquidity window from UTC timestamp.
 */
export function analyzeTradingSession(timestampMs: number): {
  session: TradingSessionId;
  labelFa: string;
  liquidityMult: number;
  isWeekend: boolean;
  confidenceDelta: number;
} {
  const d = new Date(timestampMs);
  const day = d.getUTCDay(); // 0=Sun, 6=Sat
  const hour = d.getUTCHours();

  if (day === 0 || day === 6) {
    return {
      session: 'WEEKEND',
      labelFa: SESSION_LABEL_FA.WEEKEND,
      liquidityMult: 0.65,
      isWeekend: true,
      confidenceDelta: -4,
    };
  }
  if (hour >= 13 && hour <= 16) {
    return {
      session: 'NY_LONDON_OVERLAP',
      labelFa: SESSION_LABEL_FA.NY_LONDON_OVERLAP,
      liquidityMult: 1.25,
      isWeekend: false,
      confidenceDelta: 2,
    };
  }
  if (hour >= 7 && hour <= 9) {
    return {
      session: 'LONDON_OPEN',
      labelFa: SESSION_LABEL_FA.LONDON_OPEN,
      liquidityMult: 1.05,
      isWeekend: false,
      confidenceDelta: 0,
    };
  }
  if (hour >= 10 && hour <= 12) {
    return {
      session: 'LONDON',
      labelFa: SESSION_LABEL_FA.LONDON,
      liquidityMult: 1.0,
      isWeekend: false,
      confidenceDelta: 0,
    };
  }
  if (hour >= 17 && hour <= 21) {
    return {
      session: 'NEW_YORK',
      labelFa: SESSION_LABEL_FA.NEW_YORK,
      liquidityMult: 1.05,
      isWeekend: false,
      confidenceDelta: 0,
    };
  }
  if (hour >= 22) {
    return {
      session: 'DEAD_ZONE',
      labelFa: SESSION_LABEL_FA.DEAD_ZONE,
      liquidityMult: 0.75,
      isWeekend: false,
      confidenceDelta: -2,
    };
  }
  return {
    session: 'ASIA',
    labelFa: SESSION_LABEL_FA.ASIA,
    liquidityMult: 0.85,
    isWeekend: false,
    confidenceDelta: -1,
  };
}

/**
 * Computes watchlist-level breadth (% bullish over short window) and cross-sectional dispersion.
 */
export function computeMarketBreadth(
  candlesBySymbol: Record<string, Candle[]>
): { breadthBullPct: number; dispersionPct: number; sampleSize: number } {
  const rets: number[] = [];
  let bull = 0;
  for (const list of Object.values(candlesBySymbol)) {
    if (!list || list.length < 15) continue;
    const last = list[list.length - 1].close;
    const prev = list[list.length - 9].close;
    if (prev <= 0) continue;
    const r = (last - prev) / prev;
    rets.push(r * 100);
    if (r > 0) bull += 1;
  }
  const n = rets.length;
  if (n < 3) return { breadthBullPct: 50, dispersionPct: 1.2, sampleSize: n };
  const mean = rets.reduce((a, b) => a + b, 0) / n;
  const variance = rets.reduce((a, b) => a + (b - mean) * (b - mean), 0) / n;
  return {
    breadthBullPct: Math.round((bull / n) * 100),
    dispersionPct: Number(Math.sqrt(variance).toFixed(2)),
    sampleSize: n,
  };
}

/**
 * Computes rolling asymmetric BTC Up-Beta / Down-Beta, correlation, idiosyncratic alpha,
 * and short-horizon BTC lead-lag signal for an altcoin.
 */
export function computeCrossAssetContext(params: {
  symbol: string;
  candles: Candle[];
  btcCandles?: Candle[];
  breadthBullPct?: number;
  dispersionPct?: number;
}): CrossAssetContext {
  const { symbol, candles, btcCandles, breadthBullPct = 50, dispersionPct = 1.2 } = params;
  const isBtc = symbol.toUpperCase() === 'BTCUSDT';
  if (isBtc || !btcCandles || btcCandles.length < 35 || candles.length < 35) {
    return {
      btcCorr: isBtc ? 1 : 0,
      btcBetaUp: isBtc ? 1 : 1,
      btcBetaDown: isBtc ? 1 : 1,
      idiosyncraticAlphaPct: 0,
      btcLeadLagPct: 0,
      btcTrendDir: 0,
      breadthBullPct,
      dispersionPct,
      ready: false,
    };
  }

  // Align strictly by exact timestamp (no lookahead)
  const btcMap = new Map<number, number>();
  for (const c of btcCandles) btcMap.set(c.time, c.close);

  const alignedCoin: number[] = [];
  const alignedBtc: number[] = [];
  const start = Math.max(0, candles.length - 65);
  for (let i = start; i < candles.length; i++) {
    const bp = btcMap.get(candles[i].time);
    if (bp !== undefined && bp > 0 && candles[i].close > 0) {
      alignedCoin.push(candles[i].close);
      alignedBtc.push(bp);
    }
  }
  if (alignedCoin.length < 25) {
    return {
      btcCorr: 0,
      btcBetaUp: 1,
      btcBetaDown: 1,
      idiosyncraticAlphaPct: 0,
      btcLeadLagPct: 0,
      btcTrendDir: 0,
      breadthBullPct,
      dispersionPct,
      ready: false,
    };
  }

  const rCoin: number[] = [];
  const rBtc: number[] = [];
  for (let i = 1; i < alignedCoin.length; i++) {
    rCoin.push((alignedCoin[i] - alignedCoin[i - 1]) / alignedCoin[i - 1]);
    rBtc.push((alignedBtc[i] - alignedBtc[i - 1]) / alignedBtc[i - 1]);
  }
  const n = rCoin.length;
  const mc = rCoin.reduce((a, b) => a + b, 0) / n;
  const mb = rBtc.reduce((a, b) => a + b, 0) / n;
  let cov = 0;
  let vc = 0;
  let vb = 0;
  let upCov = 0;
  let upVar = 0;
  let downCov = 0;
  let downVar = 0;

  for (let i = 0; i < n; i++) {
    const dc = rCoin[i] - mc;
    const db = rBtc[i] - mb;
    cov += dc * db;
    vc += dc * dc;
    vb += db * db;
    if (rBtc[i] >= 0) {
      upCov += rCoin[i] * rBtc[i];
      upVar += rBtc[i] * rBtc[i];
    } else {
      downCov += rCoin[i] * rBtc[i];
      downVar += rBtc[i] * rBtc[i];
    }
  }

  const corr = vc > 1e-14 && vb > 1e-14 ? clamp(cov / Math.sqrt(vc * vb), -1, 1) : 0;
  const overallBeta = vb > 1e-14 ? clamp(cov / vb, -0.5, 3.0) : 1;
  const betaUp = upVar > 1e-14 ? clamp(upCov / upVar, 0, 3.0) : overallBeta;
  const betaDown = downVar > 1e-14 ? clamp(downCov / downVar, 0, 3.5) : overallBeta;

  // Idiosyncratic alpha over last 12 bars
  const look = Math.min(12, alignedCoin.length - 1);
  const coinRet12 = (alignedCoin[alignedCoin.length - 1] - alignedCoin[alignedCoin.length - 1 - look]) /
    alignedCoin[alignedCoin.length - 1 - look];
  const btcRet12 = (alignedBtc[alignedBtc.length - 1] - alignedBtc[alignedBtc.length - 1 - look]) /
    alignedBtc[alignedBtc.length - 1 - look];
  const usedBeta = btcRet12 >= 0 ? betaUp : betaDown;
  const alphaPct = (coinRet12 - usedBeta * btcRet12) * 100;

  // Short-horizon BTC lead-lag (last 3 bars: positive = BTC moved up more than coin priced in)
  const lagLook = Math.min(3, alignedCoin.length - 1);
  const btcLag = (alignedBtc[alignedBtc.length - 1] - alignedBtc[alignedBtc.length - 1 - lagLook]) /
    alignedBtc[alignedBtc.length - 1 - lagLook];
  const coinLag = (alignedCoin[alignedCoin.length - 1] - alignedCoin[alignedCoin.length - 1 - lagLook]) /
    alignedCoin[alignedCoin.length - 1 - lagLook];
  const leadLagPct = corr >= 0.45 ? (btcLag * usedBeta - coinLag) * 100 : 0;

  const btcTrendDir = btcRet12 > 0.004 ? 1 : btcRet12 < -0.004 ? -1 : 0;

  return {
    btcCorr: Number(corr.toFixed(2)),
    btcBetaUp: Number(betaUp.toFixed(2)),
    btcBetaDown: Number(betaDown.toFixed(2)),
    idiosyncraticAlphaPct: Number(clamp(alphaPct, -25, 25).toFixed(2)),
    btcLeadLagPct: Number(clamp(leadLagPct, -12, 12).toFixed(2)),
    btcTrendDir,
    breadthBullPct,
    dispersionPct,
    ready: true,
  };
}

/**
 * Computes the 4 new Fort APEX institutional quant/microstructure factor scores & metadata.
 */
export function evaluateApexLayer(params: {
  symbol: string;
  candles: Candle[];
  cvdSlope: number;
  fundingRate?: number;
  orderBook?: OrderBookSnapshot;
  derivatives?: DerivativesSnapshot;
  crossAsset?: CrossAssetContext;
}): {
  metrics: ApexMetrics;
  hurstFactor: { score: number; summaryFa: string; metric: string };
  orderBookFactor: { score: number; summaryFa: string; metric: string };
  derivativesFactor: { score: number; summaryFa: string; metric: string };
  crossAssetFactor: { score: number; summaryFa: string; metric: string };
  sessionConfidenceDelta: number;
  entropyPenalty: number;
  warningsFa: string[];
} {
  const { symbol, candles, cvdSlope, fundingRate, orderBook, derivatives, crossAsset } = params;
  const closes = candles.map((c) => c.close);
  const last = candles[candles.length - 1];
  const warningsFa: string[] = [];

  const archetype = classifyCoinArchetype(symbol, candles);
  const hurst = computeHurstExponent(closes, 100);
  const entropy = computePermutationEntropy(closes, 60);
  const efficiencyRatio = computeKaufmanER(closes, 14);
  const choppiness = computeChoppinessIndex(candles, 14);
  const gkShort = computeGarmanKlassVolPct(candles, 10);
  const gkLong = computeGarmanKlassVolPct(candles, 50);
  const volRatio = Number((gkShort / Math.max(gkLong, 0.01)).toFixed(2));
  const { zScore, skewness } = computeZScoreAndSkew(closes, 30);
  const { vpin, signedFlow } = computeVpinProxy(candles, 20);
  const { avwapHigh, avwapLow } = computeAnchoredVwaps(candles, 80);
  const sessionInfo = analyzeTradingSession(last.time * 1000);

  // Predictability score in [0..100] combining low entropy, Hurst distance from 0.5, and low chop
  const hurstEdge = clamp(Math.abs(hurst - 0.5) / 0.25, 0, 1);
  const entropyOrder = clamp((1 - entropy) / 0.35, 0, 1);
  const chopEdge = clamp(Math.abs(50 - choppiness) / 28, 0, 1);
  const predictabilityPct = Math.round(clamp((entropyOrder * 0.45 + hurstEdge * 0.35 + chopEdge * 0.2) * 100, 5, 98));

  // Entropy noise penalty when price series resembles pure random walk
  let entropyPenalty = 0;
  if (entropy >= 0.94 && Math.abs(hurst - 0.5) < 0.05) {
    entropyPenalty = -7;
    warningsFa.push(`آنتروپی بازار بسیار بالاست (PE=${entropy.toFixed(2)}، H=${hurst.toFixed(2)})؛ رفتار فعلی شبیه حرکت تصادفی است.`);
  } else if (choppiness >= 64) {
    entropyPenalty = -5;
    warningsFa.push(`شاخص آشفتگی (CHOP=${choppiness.toFixed(0)}) بالاست؛ بازار در فاز فرسایشی/رنج فشرده است.`);
  }
  if (sessionInfo.isWeekend) {
    warningsFa.push('آخر هفته میلادی است؛ نقدینگی صرافی‌ها کمتر و احتمال شکست جعلی بیشتر است.');
  }
  if (volRatio >= 1.9) {
    warningsFa.push(`شوک نوسان Garman-Klass (${volRatio}x میانگین)؛ حد ضرر با احتیاط بیشتر تنظیم شد.`);
  }

  // --- Factor 13: Hurst + Entropy + Efficiency + OU Z-Score + Anchored VWAP ---
  let hurstScore = 0;
  let hurstSummary = '';
  const priceVsAvwap =
    last.close > avwapHigh ? 0.22 : last.close < avwapLow ? -0.22 : (last.close - (avwapHigh + avwapLow) / 2) / Math.max(avwapHigh - avwapLow, 1e-12) * 0.2;

  if (hurst >= 0.55 && choppiness < 58) {
    // Persistent trending physics: ride displacement & AVWAP breakout
    const dir = zScore >= 0 ? 1 : -1;
    const strength = clamp((hurst - 0.5) * 2.8 + efficiencyRatio * 0.7, 0.2, 0.95);
    hurstScore = clamp(dir * strength * 0.8 + priceVsAvwap, -1, 1);
    hurstSummary = `فیزیک رونددار (H=${hurst.toFixed(2)}، ER=${efficiencyRatio.toFixed(2)}) — حرکت ${dir > 0 ? 'صعودی' : 'نزولی'} تداوم دارد`;
  } else if (hurst <= 0.45) {
    // Anti-persistent mean-reverting physics: fade extreme OU Z-score
    if (Math.abs(zScore) >= 1.2) {
      hurstScore = clamp(-Math.sign(zScore) * clamp((Math.abs(zScore) - 0.8) / 1.8, 0.25, 0.9), -1, 1);
      hurstSummary = `بازگشت به میانگین (H=${hurst.toFixed(2)}، Z=${zScore.toFixed(1)}) — احتمال برگشت ${hurstScore > 0 ? 'رو به بالا' : 'رو به پایین'}`;
    } else {
      hurstScore = clamp(-zScore * 0.2, -0.3, 0.3);
      hurstSummary = `رژیم بازگشت به میانگین (H=${hurst.toFixed(2)}) اما قیمت هنوز به حد افراط نرسیده`;
    }
  } else {
    // Random-walk band: stay mild, rely only on anchored VWAP & efficiency
    hurstScore = clamp(priceVsAvwap * (1 - entropy * 0.5), -0.25, 0.25);
    hurstSummary = `ناحیه خنثی/تصادفی (H=${hurst.toFixed(2)}، CHOP=${choppiness.toFixed(0)})`;
  }

  // --- Factor 14: Live Order-Book Imbalance (OBI) + Spread + VPIN × CVD quadrant ---
  let obScore = 0;
  let obSummary = 'دفتر سفارش زنده دریافت نشد (تکیه بر VPIN داخلی)';
  let obMetric = `VPIN ${(vpin * 100).toFixed(0)}%`;
  if (orderBook && orderBook.bestBid > 0 && orderBook.bestAsk > 0) {
    const obi = clamp(orderBook.weightedObi, -1, 1);
    const alignedWithCvd = Math.sign(obi) === Math.sign(cvdSlope) && Math.abs(cvdSlope) > 0.1;
    // Wide spread reduces reliability
    const spreadPenalty = orderBook.spreadBps > 12 ? 0.6 : orderBook.spreadBps > 6 ? 0.85 : 1;
    let rawOb = obi * 0.72 + signedFlow * 0.28;
    if (alignedWithCvd) rawOb *= 1.15;
    if (orderBook.bidWallNear && !orderBook.askWallNear) rawOb += 0.15;
    if (orderBook.askWallNear && !orderBook.bidWallNear) rawOb -= 0.15;
    obScore = clamp(rawOb * spreadPenalty, -1, 1);
    obMetric = `OBI ${obi >= 0 ? '+' : ''}${(obi * 100).toFixed(0)}%`;
    obSummary = `عمق دفتر سفارش (${orderBook.source.toUpperCase()}): ${obi > 0.18 ? 'برتری خریداران' : obi < -0.18 ? 'برتری فروشندگان' : 'متعادل'} · اسپرد ${orderBook.spreadBps.toFixed(1)}bps${alignedWithCvd ? ' · هم‌سو با CVD' : ''}`;
    if (orderBook.spreadBps > 15) {
      warningsFa.push(`اسپرد دفتر سفارش بالاست (${orderBook.spreadBps.toFixed(1)} bps)؛ ریسک اسلیپیج وجود دارد.`);
    }
  } else {
    // Graceful OHLCV fallback using VPIN signed flow
    obScore = clamp(signedFlow * (vpin > 0.45 ? 0.5 : 0.25), -0.5, 0.5);
  }

  // --- Factor 15: Derivatives Positioning (4-Quadrant Price × OI + Funding + L/S Ratio) ---
  let derivScore = 0;
  let quadrant: FuturesQuadrant = 'NEUTRAL';
  let derivSummary = 'داده مشتقات (OI) برای این ارز در دسترس نبود';
  let derivMetric = fundingRate !== undefined ? `FR ${(fundingRate * 100).toFixed(3)}%` : '—';
  const look4 = Math.min(4, closes.length - 1);
  const priceChg4 = (closes[closes.length - 1] - closes[closes.length - 1 - look4]) / Math.max(closes[closes.length - 1 - look4], 1e-12) * 100;
  const fr = derivatives?.fundingRate ?? fundingRate;
  const oiChg = derivatives?.oiChangePct;
  const ls = derivatives?.longShortRatio;

  if (oiChg !== undefined && Number.isFinite(oiChg)) {
    const pUp = priceChg4 >= 0.15;
    const pDn = priceChg4 <= -0.15;
    const oiUp = oiChg >= 0.2;
    const oiDn = oiChg <= -0.2;

    if (pUp && oiUp) {
      quadrant = 'LONG_BUILDUP';
      derivScore = fr !== undefined && fr * 100 >= 0.06 ? 0.1 : 0.62;
    } else if (pUp && oiDn) {
      quadrant = 'SHORT_COVERING';
      derivScore = -0.15; // fragile advance driven by short covering
    } else if (pDn && oiUp) {
      quadrant = 'SHORT_BUILDUP';
      derivScore = fr !== undefined && fr * 100 <= -0.04 ? -0.1 : -0.62;
    } else if (pDn && oiDn) {
      quadrant = 'LONG_LIQUIDATION';
      derivScore = 0.28; // forced selling exhaustion, potential rebound
    }

    // Contrarian squeeze boost when OI is piling up against extreme funding
    if (oiUp && fr !== undefined) {
      if (fr * 100 <= -0.04 && pUp) {
        derivScore = clamp(derivScore + 0.35, -1, 1); // shorts trapped & squeezed!
      } else if (fr * 100 >= 0.06 && pDn) {
        derivScore = clamp(derivScore - 0.35, -1, 1); // longs trapped & squeezed!
      }
    }

    if (ls !== undefined && Number.isFinite(ls)) {
      if (ls >= 2.2) derivScore -= 0.18; // overly crowded retail longs
      else if (ls <= 0.55) derivScore += 0.18; // overly crowded retail shorts
    }
    derivScore = clamp(derivScore, -1, 1);
    derivMetric = `OI ${oiChg >= 0 ? '+' : ''}${oiChg.toFixed(1)}%`;
    derivSummary = `${QUADRANT_LABEL_FA[quadrant]} (تغییر OI: ${oiChg >= 0 ? '+' : ''}${oiChg.toFixed(2)}%${ls ? `، L/S: ${ls.toFixed(2)}` : ''})`;
  } else if (fr !== undefined && Number.isFinite(fr)) {
    const frPct = fr * 100;
    if (frPct >= 0.05) derivScore = -clamp((frPct - 0.03) * 8, 0.15, 0.65);
    else if (frPct <= -0.03) derivScore = clamp((Math.abs(frPct) - 0.02) * 8, 0.15, 0.65);
    derivSummary = `فاندینگ‌ریت: ${frPct >= 0 ? '+' : ''}${frPct.toFixed(4)}%`;
  }

  // --- Factor 16: Cross-Asset BTC Beta, Idiosyncratic Alpha, Lead-Lag & Market Breadth ---
  let xaScore = 0;
  let xaSummary = 'داده‌های همبستگی بازار در حال جمع‌آوری است';
  let xaMetric = '—';
  if (crossAsset && crossAsset.ready) {
    const alphaPart = clamp(crossAsset.idiosyncraticAlphaPct / 4.5, -0.55, 0.55);
    const leadPart = clamp(crossAsset.btcLeadLagPct / 2.2, -0.35, 0.35);
    const breadthPart = clamp((crossAsset.breadthBullPct - 50) / 80, -0.25, 0.25);
    // High cross-sectional dispersion reduces momentum ranking reliability
    const dispScale = crossAsset.dispersionPct > 6 ? 0.65 : 1;
    xaScore = clamp((alphaPart + leadPart + breadthPart) * dispScale, -1, 1);
    xaMetric = `α ${crossAsset.idiosyncraticAlphaPct >= 0 ? '+' : ''}${crossAsset.idiosyncraticAlphaPct.toFixed(1)}%`;
    xaSummary = `آلفا: ${crossAsset.idiosyncraticAlphaPct >= 0 ? '+' : ''}${crossAsset.idiosyncraticAlphaPct.toFixed(1)}% · بتا BTC (↑${crossAsset.btcBetaUp}/↓${crossAsset.btcBetaDown}) · وسعت بازار ${crossAsset.breadthBullPct}%`;
    if (crossAsset.btcTrendDir === -1 && crossAsset.btcBetaDown >= 1.25) {
      warningsFa.push(`بیت‌کوین نزولی است و بتای نزولی این ارز بالاست (${crossAsset.btcBetaDown})؛ لانگ پرریسک‌تر است.`);
    }
  } else if (symbol.toUpperCase() === 'BTCUSDT' && crossAsset) {
    const breadthPart = clamp((crossAsset.breadthBullPct - 50) / 60, -0.5, 0.5);
    xaScore = breadthPart;
    xaMetric = `وسعت ${crossAsset.breadthBullPct}%`;
    xaSummary = `${crossAsset.breadthBullPct}% ارزهای واچ‌لیست در فاز صعودی کوتاه‌مدت هستند (پراکندگی ${crossAsset.dispersionPct}%)`;
  }

  return {
    metrics: {
      archetype,
      archetypeLabelFa: ARCHETYPE_LABEL_FA[archetype],
      hurst,
      entropy,
      predictabilityPct,
      efficiencyRatio,
      choppiness,
      garmanKlassVolPct: gkShort,
      volRatio,
      zScore,
      skewness,
      vpin,
      avwapHigh,
      avwapLow,
      session: sessionInfo.session,
      sessionLabelFa: sessionInfo.labelFa,
      isWeekend: sessionInfo.isWeekend,
      liquidityMult: sessionInfo.liquidityMult,
      futuresQuadrant: quadrant,
      futuresQuadrantFa: QUADRANT_LABEL_FA[quadrant],
      orderBook,
      derivatives,
      crossAsset,
    },
    hurstFactor: {
      score: Number(hurstScore.toFixed(3)),
      summaryFa: hurstSummary,
      metric: `H=${hurst.toFixed(2)}`,
    },
    orderBookFactor: {
      score: Number(obScore.toFixed(3)),
      summaryFa: obSummary,
      metric: obMetric,
    },
    derivativesFactor: {
      score: Number(derivScore.toFixed(3)),
      summaryFa: derivSummary,
      metric: derivMetric,
    },
    crossAssetFactor: {
      score: Number(xaScore.toFixed(3)),
      summaryFa: xaSummary,
      metric: xaMetric,
    },
    sessionConfidenceDelta: sessionInfo.confidenceDelta,
    entropyPenalty,
    warningsFa,
  };
}
