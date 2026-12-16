import type {
  Candle,
  DataSourceMode,
  DataSourceOrigin,
  ExchangeId,
  TickerInfo,
  Timeframe,
} from '../types/trading';
import { httpRequest, resolveEndpoint } from './http';

const TF_SECONDS: Record<Timeframe, number> = {
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
};

const BYBIT_INTERVAL: Record<Timeframe, string> = {
  '5m': '5',
  '15m': '15',
  '1h': '60',
  '4h': '240',
};

const BASE_PRICES: Record<string, { price: number; vol: number; vol24: number }> = {
  BTCUSDT: { price: 96420, vol: 0.0052, vol24: 28_500_000_000 },
  ETHUSDT: { price: 3415, vol: 0.0068, vol24: 16_200_000_000 },
  SOLUSDT: { price: 198.4, vol: 0.0098, vol24: 4_800_000_000 },
  BNBUSDT: { price: 668.5, vol: 0.0056, vol24: 1_900_000_000 },
  XRPUSDT: { price: 2.34, vol: 0.0112, vol24: 5_400_000_000 },
  TONUSDT: { price: 5.18, vol: 0.0092, vol24: 420_000_000 },
  DOGEUSDT: { price: 0.318, vol: 0.0124, vol24: 2_700_000_000 },
  ADAUSDT: { price: 0.892, vol: 0.0095, vol24: 1_100_000_000 },
  AVAXUSDT: { price: 38.6, vol: 0.0102, vol24: 740_000_000 },
  LINKUSDT: { price: 21.8, vol: 0.0091, vol24: 860_000_000 },
  TRXUSDT: { price: 0.258, vol: 0.0062, vol24: 910_000_000 },
  SUIUSDT: { price: 3.84, vol: 0.0128, vol24: 1_450_000_000 },
  NEARUSDT: { price: 5.42, vol: 0.0105, vol24: 380_000_000 },
  LTCUSDT: { price: 108.4, vol: 0.0072, vol24: 640_000_000 },
};

// Track recent live exchange outage so offline/sandbox preview stays snappy (retries every 45s)
const exchangeCooldownUntil: Record<ExchangeId, number> = {
  toobit: 0,
  binance: 0,
  bybit: 0,
};

function normalizeBinanceLikeKlines(rows: unknown): Candle[] {
  if (!Array.isArray(rows)) return [];
  const candles: Candle[] = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 6) continue;
    const tMs = Number(r[0]);
    const open = Number(r[1]);
    const high = Number(r[2]);
    const low = Number(r[3]);
    const close = Number(r[4]);
    const volume = Number(r[5]);
    if (!Number.isFinite(tMs) || !Number.isFinite(close) || close <= 0) continue;
    candles.push({
      time: Math.floor(tMs / 1000),
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) ? volume : 0,
    });
  }
  candles.sort((a, b) => a.time - b.time);
  return candles;
}

async function fetchFromToobit(symbol: string, tf: Timeframe, limit: number): Promise<Candle[]> {
  const path = `/quote/v1/klines?symbol=${encodeURIComponent(symbol)}&interval=${tf}&limit=${limit}`;
  const url = resolveEndpoint('https://api.toobit.com', '/proxy/toobit', path);
  const res = await httpRequest<unknown>({ url, timeoutMs: 3200 });
  if (!res.ok) throw new Error(`Toobit HTTP ${res.status}`);
  const candles = normalizeBinanceLikeKlines(res.data);
  if (candles.length < 20) throw new Error('Toobit empty klines');
  return candles;
}

async function fetchFromBinance(symbol: string, tf: Timeframe, limit: number): Promise<Candle[]> {
  const path = `/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${tf}&limit=${limit}`;
  const url = resolveEndpoint('https://data-api.binance.vision', '/proxy/binance-data', path);
  const res = await httpRequest<unknown>({ url, timeoutMs: 3200 });
  if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
  const candles = normalizeBinanceLikeKlines(res.data);
  if (candles.length < 20) throw new Error('Binance empty klines');
  return candles;
}

async function fetchFromBybit(symbol: string, tf: Timeframe, limit: number): Promise<Candle[]> {
  const interval = BYBIT_INTERVAL[tf];
  const path = `/v5/market/kline?category=linear&symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`;
  const url = resolveEndpoint('https://api.bybit.com', '/proxy/bybit', path);
  const res = await httpRequest<{ retCode?: number; result?: { list?: unknown[] } }>({
    url,
    timeoutMs: 3200,
  });
  if (!res.ok || res.data?.retCode !== 0 || !Array.isArray(res.data?.result?.list)) {
    throw new Error(`Bybit HTTP ${res.status}`);
  }
  const candles = normalizeBinanceLikeKlines(res.data.result.list);
  if (candles.length < 20) throw new Error('Bybit empty klines');
  return candles;
}

// Deterministic seeded PRNG (Mulberry32) so simulated market history is reproducible and coherent
function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const simCache = new Map<string, Candle[]>();

function getSimProfile(symbol: string) {
  if (BASE_PRICES[symbol]) return BASE_PRICES[symbol];
  const h = hashSeed(symbol);
  return {
    price: Number((1.5 + (h % 250) * 0.37).toFixed(3)),
    vol: 0.0085,
    vol24: 250_000_000,
  };
}

/**
 * Generates realistic regime-switching OHLCV candles for offline / demo preview mode.
 * Clearly tagged with source = 'simulated' in the UI.
 */
export function getSimulatedCandles(symbol: string, tf: Timeframe, limit = 220): Candle[] {
  const key = `${symbol}:${tf}`;
  const tfSec = TF_SECONDS[tf];
  const nowSec = Math.floor(Date.now() / 1000);
  const currentBucket = Math.floor(nowSec / tfSec) * tfSec;
  const profile = getSimProfile(symbol);
  const scaleVol = profile.vol * Math.sqrt(tfSec / 900);

  const existing = simCache.get(key);
  if (existing && existing.length >= limit) {
    // Evolve the live candle smoothly on every poll
    const cloned = existing.slice(-limit).map((c) => ({ ...c }));
    const last = cloned[cloned.length - 1];
    const rand = Math.random;
    const shock = (rand() - 0.5) * 2 * scaleVol * 0.42;

    if (currentBucket > last.time) {
      const open = last.close;
      const close = Math.max(open * 0.5, open * (1 + shock));
      const high = Math.max(open, close) * (1 + rand() * scaleVol * 0.25);
      const low = Math.min(open, close) * (1 - rand() * scaleVol * 0.25);
      cloned.push({
        time: currentBucket,
        open,
        high,
        low,
        close,
        volume: (profile.vol24 / 96 / open) * (0.35 + rand() * 0.7),
      });
      if (cloned.length > limit) cloned.shift();
    } else {
      const nextClose = Math.max(last.open * 0.7, last.close * (1 + shock));
      last.close = nextClose;
      last.high = Math.max(last.high, nextClose);
      last.low = Math.min(last.low, nextClose);
      last.volume *= 1 + rand() * 0.04;
    }
    simCache.set(key, cloned);
    return cloned;
  }

  // Build fresh historical regime-switching series anchored to realistic base price
  const rng = mulberry32(hashSeed(`${symbol}_${tf}_202612`));
  const gauss = () => {
    const u1 = Math.max(1e-7, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  // Start slightly offset so recent regimes look diverse across symbols (some trending up, some down, some ranging)
  const rawCloses: number[] = [];
  let p = profile.price * (0.94 + rng() * 0.12);
  let regimeDrift = (rng() - 0.48) * scaleVol * 0.28;
  let regimeBarsLeft = 18 + Math.floor(rng() * 35);
  const symbolBiasIdx = hashSeed(symbol) % 3;

  for (let i = 0; i < limit; i++) {
    regimeBarsLeft--;
    if (regimeBarsLeft <= 0) {
      regimeBarsLeft = 20 + Math.floor(rng() * 40);
      const r = rng();
      if (r < 0.38) regimeDrift = scaleVol * (0.14 + rng() * 0.16);
      else if (r < 0.76) regimeDrift = -scaleVol * (0.14 + rng() * 0.16);
      else regimeDrift = (rng() - 0.5) * scaleVol * 0.04;
    }

    // Give the final 35 bars varied clear setups across the watchlist so the scanner demonstrates LONG, SHORT, and NEUTRAL
    let drift = regimeDrift;
    if (i > limit - 35) {
      if (symbolBiasIdx === 0) drift = scaleVol * 0.22;
      else if (symbolBiasIdx === 1) drift = -scaleVol * 0.2;
      else drift = Math.sin(i * 0.45) * scaleVol * 0.08;
    }

    const ret = drift + gauss() * scaleVol * 0.78;
    p = Math.max(profile.price * 0.35, p * Math.exp(ret));
    rawCloses.push(p);
  }

  // Anchor final close near profile.price
  const ratio = profile.price / rawCloses[rawCloses.length - 1];
  const candles: Candle[] = [];
  const startTime = currentBucket - (limit - 1) * tfSec;

  for (let i = 0; i < limit; i++) {
    const close = rawCloses[i] * ratio;
    const open = i === 0 ? close * (1 + (rng() - 0.5) * scaleVol * 0.5) : candles[i - 1].close;
    const body = Math.abs(close - open);
    const wickScale = Math.max(body * 0.65, close * scaleVol * 0.45);
    const high = Math.max(open, close) + rng() * wickScale;
    const low = Math.max(close * 0.2, Math.min(open, close) - rng() * wickScale);
    const baseVol = profile.vol24 / (86400 / tfSec) / close;
    const vol = baseVol * (0.55 + (body / (close * scaleVol + 1e-9)) * 0.9 + rng() * 0.7);
    candles.push({
      time: startTime + i * tfSec,
      open,
      high,
      low,
      close,
      volume: Math.max(vol, 1),
    });
  }

  simCache.set(key, candles);
  return candles;
}

export function clearExchangeCooldowns(): void {
  exchangeCooldownUntil.toobit = 0;
  exchangeCooldownUntil.binance = 0;
  exchangeCooldownUntil.bybit = 0;
}

export async function fetchCandles(params: {
  symbol: string;
  timeframe: Timeframe;
  mode: DataSourceMode;
  limit?: number;
}): Promise<{ candles: Candle[]; source: DataSourceOrigin; warning?: string }> {
  const { symbol, timeframe, mode, limit = 220 } = params;
  const upper = symbol.toUpperCase();

  if (mode === 'simulated') {
    return { candles: getSimulatedCandles(upper, timeframe, limit), source: 'simulated' };
  }

  const order: ExchangeId[] =
    mode === 'auto'
      ? ['binance', 'bybit', 'toobit']
      : [mode, ...(['binance', 'bybit', 'toobit'] as ExchangeId[]).filter((e) => e !== mode)];

  const now = Date.now();
  const errors: string[] = [];

  for (const ex of order) {
    if (exchangeCooldownUntil[ex] > now) continue;
    try {
      const candles =
        ex === 'toobit'
          ? await fetchFromToobit(upper, timeframe, limit)
          : ex === 'binance'
            ? await fetchFromBinance(upper, timeframe, limit)
            : await fetchFromBybit(upper, timeframe, limit);
      return { candles, source: ex };
    } catch (err) {
      exchangeCooldownUntil[ex] = now + 45_000;
      errors.push(`${ex}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  return {
    candles: getSimulatedCandles(upper, timeframe, limit),
    source: 'simulated',
    warning: errors.length > 0 ? errors.join(' | ') : 'سرور صرافی‌ها در این محیط در دسترس نبود',
  };
}

export function buildTickerFromCandles(
  symbol: string,
  candles: Candle[],
  timeframe: Timeframe,
  source: DataSourceOrigin
): TickerInfo {
  const len = candles.length;
  const last = candles[len - 1];
  const barsIn24h = Math.min(len - 1, Math.round(86400 / TF_SECONDS[timeframe]));
  const ref = candles[Math.max(0, len - 1 - barsIn24h)];
  const slice = candles.slice(Math.max(0, len - barsIn24h));
  let high24h = last.high;
  let low24h = last.low;
  let vol24h = 0;
  for (const c of slice) {
    if (c.high > high24h) high24h = c.high;
    if (c.low < low24h) low24h = c.low;
    vol24h += c.volume * c.close;
  }
  const change24hPct = ref.close > 0 ? ((last.close - ref.close) / ref.close) * 100 : 0;
  return {
    symbol,
    price: last.close,
    change24hPct: Number(change24hPct.toFixed(2)),
    high24h,
    low24h,
    volume24h: vol24h,
    source,
    updatedAt: Date.now(),
  };
}
