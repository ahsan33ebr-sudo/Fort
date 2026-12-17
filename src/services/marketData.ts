import type {
  Candle,
  CandleInterval,
  DataSourceMode,
  DataSourceOrigin,
  DerivativesSnapshot,
  ExchangeId,
  MarketProviderId,
  MarketType,
  OrderBookSnapshot,
  TickerInfo,
} from '../types/trading';
import { toPersianDigitsNormalized } from '../utils/format';
import { httpRequest, resolveEndpoint } from './http';

export const INTERVAL_SECONDS: Record<CandleInterval, number> = {
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

const BYBIT_INTERVAL: Record<CandleInterval, string> = {
  '5m': '5',
  '15m': '15',
  '1h': '60',
  '4h': '240',
  '1d': 'D',
};

const OKX_INTERVAL: Record<CandleInterval, string> = {
  '5m': '5m',
  '15m': '15m',
  '1h': '1H',
  '4h': '4H',
  '1d': '1Dutc',
};

const KUCOIN_INTERVAL: Record<CandleInterval, string> = {
  '5m': '5min',
  '15m': '15min',
  '1h': '1hour',
  '4h': '4hour',
  '1d': '1day',
};

const MEXC_INTERVAL: Record<CandleInterval, string> = {
  '5m': '5m',
  '15m': '15m',
  '1h': '60m',
  '4h': '4h',
  '1d': '1d',
};

const ALL_PROVIDERS: MarketProviderId[] = ['toobit', 'bybit', 'binance', 'okx', 'kucoin', 'mexc'];

const PERSIAN_INPUT_MAP: Array<[RegExp, string]> = [
  [/بیت[\s‌-]*کوین/i, 'BTCUSDT'],
  [/اتریوم|اتريوم/i, 'ETHUSDT'],
  [/سولانا/i, 'SOLUSDT'],
  [/بی[\s‌-]*ان[\s‌-]*بی|بایننس[\s‌-]*کوین/i, 'BNBUSDT'],
  [/ریپل|ريپل/i, 'XRPUSDT'],
  [/تون[\s‌-]*کوین|^تون$/i, 'TONUSDT'],
  [/دوج[\s‌-]*کوین|^دوج$/i, 'DOGEUSDT'],
  [/کاردانو/i, 'ADAUSDT'],
  [/آوالانچ|اوالانچ/i, 'AVAXUSDT'],
  [/چین[\s‌-]*لینک|^لینک$/i, 'LINKUSDT'],
  [/لایت[\s‌-]*کوین/i, 'LTCUSDT'],
  [/ترون/i, 'TRXUSDT'],
  [/سویی|سويي/i, 'SUIUSDT'],
  [/نیر/i, 'NEARUSDT'],
  [/پپه/i, 'PEPEUSDT'],
  [/شیبا/i, 'SHIBUSDT'],
  [/فلوکی/i, 'FLOKIUSDT'],
  [/نات[\s‌-]*کوین/i, 'NOTUSDT'],
  [/پولکادات/i, 'DOTUSDT'],
];

const MICRO_MEME_BASES = new Set(['PEPE', 'SHIB', 'FLOKI', 'BONK', 'LUNC', 'SATS', 'RATS', 'XEC', 'BTTC', 'CAT', 'NEIRO', 'WHY', 'CHEEMS']);

const BASE_SIM_PRICES: Record<string, { price: number; vol: number; vol24: number }> = {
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
  PEPEUSDT: { price: 0.0000184, vol: 0.015, vol24: 1_800_000_000 },
  SHIBUSDT: { price: 0.0000242, vol: 0.013, vol24: 720_000_000 },
};

class ProviderError extends Error {
  kind: 'not_found' | 'network';
  constructor(message: string, kind: 'not_found' | 'network') {
    super(message);
    this.kind = kind;
  }
}

// Per-provider network health (only cools down after 3 consecutive NETWORK errors, never on invalid symbol!)
const providerFailures: Record<MarketProviderId, number> = {
  toobit: 0,
  bybit: 0,
  binance: 0,
  okx: 0,
  kucoin: 0,
  mexc: 0,
};
const providerCooldownUntil: Record<MarketProviderId, number> = {
  toobit: 0,
  bybit: 0,
  binance: 0,
  okx: 0,
  kucoin: 0,
  mexc: 0,
};

function recordProviderSuccess(id: MarketProviderId) {
  providerFailures[id] = 0;
  providerCooldownUntil[id] = 0;
}

function recordProviderNetworkFailure(id: MarketProviderId) {
  providerFailures[id] = (providerFailures[id] ?? 0) + 1;
  if (providerFailures[id] >= 3) {
    providerCooldownUntil[id] = Date.now() + 20_000;
  }
}

export function clearExchangeCooldowns(): void {
  for (const p of ALL_PROVIDERS) {
    providerFailures[p] = 0;
    providerCooldownUntil[p] = 0;
  }
}

export function normalizeUserSymbolInput(raw: string): string {
  const trimmed = toPersianDigitsNormalized(raw).trim();
  if (!trimmed) return '';
  for (const [rx, sym] of PERSIAN_INPUT_MAP) {
    if (rx.test(trimmed)) return sym;
  }
  let upper = trimmed.toUpperCase().replace(/^[#$]/, '');
  // Handle Toobit BTC-SWAP-USDT or OKX BTC-USDT-SWAP or ETH/USDT or ETHUSDT.P
  upper = upper
    .replace(/-SWAP-USDT$/i, 'USDT')
    .replace(/-USDT-SWAP$/i, 'USDT')
    .replace(/USDT\.P$/i, 'USDT')
    .replace(/USDTPERP$/i, 'USDT')
    .replace(/[/._\s-]+/g, '')
    .replace(/[^A-Z0-9]/g, '');
  if (upper.length < 2) return '';
  if (upper.endsWith('USDT')) return upper;
  return `${upper}USDT`;
}

function baseAsset(symbol: string): string {
  return symbol.replace(/USDT$/i, '');
}

function scaleCandles(candles: Candle[], divisor: number): Candle[] {
  if (divisor === 1) return candles;
  return candles.map((c) => ({
    time: c.time,
    open: c.open / divisor,
    high: c.high / divisor,
    low: c.low / divisor,
    close: c.close / divisor,
    volume: c.volume * divisor,
  }));
}

function normalizeOhlcvArray(rows: unknown, timeInSeconds = false, kucoinOrder = false): Candle[] {
  if (!Array.isArray(rows)) return [];
  const candles: Candle[] = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 6) continue;
    const rawT = Number(r[0]);
    const open = Number(r[1]);
    const close = Number(kucoinOrder ? r[2] : r[4]);
    const high = Number(kucoinOrder ? r[3] : r[2]);
    const low = Number(kucoinOrder ? r[4] : r[3]);
    const volume = Number(r[5]);
    if (!Number.isFinite(rawT) || !Number.isFinite(close) || close <= 0) continue;
    const time = timeInSeconds || rawT < 10_000_000_000 ? Math.floor(rawT) : Math.floor(rawT / 1000);
    candles.push({
      time,
      open: Number.isFinite(open) && open > 0 ? open : close,
      high: Number.isFinite(high) && high > 0 ? high : close,
      low: Number.isFinite(low) && low > 0 ? low : close,
      close,
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    });
  }
  candles.sort((a, b) => a.time - b.time);
  return candles;
}

function isHttpSymbolError(status: number, data: unknown): boolean {
  if (status === 400 || status === 404) return true;
  if (data && typeof data === 'object') {
    const obj = data as { code?: number | string; retCode?: number; msg?: string; retMsg?: string };
    const code = String(obj.code ?? obj.retCode ?? '');
    const msg = String(obj.msg ?? obj.retMsg ?? '').toLowerCase();
    if (code === '-1121' || code === '10001' || code === '51001' || code === '400100' || code === '-100011') {
      return true;
    }
    if (msg.includes('invalid symbol') || msg.includes('not exist') || msg.includes('not supported') || msg.includes('not found')) {
      return true;
    }
  }
  return false;
}

const REQ_TIMEOUT_MS = 8500;

async function fetchToobitKlines(
  symbol: string,
  interval: CandleInterval,
  limit: number,
  marketType: MarketType
): Promise<{ candles: Candle[]; marketTypeUsed: MarketType }> {
  const base = baseAsset(symbol);
  const attempts: Array<{ querySym: string; mt: MarketType; divisor: number }> =
    marketType === 'futures'
      ? [
          { querySym: `${base}-SWAP-USDT`, mt: 'futures', divisor: 1 },
          ...(MICRO_MEME_BASES.has(base) ? [{ querySym: `1000${base}-SWAP-USDT`, mt: 'futures' as MarketType, divisor: 1000 }] : []),
          { querySym: symbol, mt: 'spot', divisor: 1 },
        ]
      : [
          { querySym: symbol, mt: 'spot', divisor: 1 },
          { querySym: `${base}-SWAP-USDT`, mt: 'futures', divisor: 1 },
        ];

  let sawNetworkErr = false;
  for (const att of attempts) {
    const path = `/quote/v1/klines?symbol=${encodeURIComponent(att.querySym)}&interval=${interval}&limit=${limit}`;
    const url = resolveEndpoint('https://api.toobit.com', '/proxy/toobit', path);
    try {
      const res = await httpRequest<unknown>({ url, timeoutMs: REQ_TIMEOUT_MS });
      if (res.ok && Array.isArray(res.data)) {
        const candles = scaleCandles(normalizeOhlcvArray(res.data), att.divisor);
        if (candles.length >= Math.min(2, limit)) {
          return { candles, marketTypeUsed: att.mt };
        }
        continue;
      }
      if (isHttpSymbolError(res.status, res.data)) continue;
      sawNetworkErr = true;
    } catch {
      sawNetworkErr = true;
    }
  }
  throw new ProviderError('Toobit unavailable', sawNetworkErr ? 'network' : 'not_found');
}

async function fetchBybitKlines(
  symbol: string,
  interval: CandleInterval,
  limit: number,
  marketType: MarketType
): Promise<{ candles: Candle[]; marketTypeUsed: MarketType }> {
  const base = baseAsset(symbol);
  const bybitInt = BYBIT_INTERVAL[interval];
  const attempts: Array<{ category: 'linear' | 'spot'; querySym: string; mt: MarketType; divisor: number }> =
    marketType === 'futures'
      ? [
          { category: 'linear', querySym: symbol, mt: 'futures', divisor: 1 },
          ...(MICRO_MEME_BASES.has(base) ? [{ category: 'linear' as const, querySym: `1000${base}USDT`, mt: 'futures' as MarketType, divisor: 1000 }] : []),
          { category: 'spot', querySym: symbol, mt: 'spot', divisor: 1 },
        ]
      : [
          { category: 'spot', querySym: symbol, mt: 'spot', divisor: 1 },
          { category: 'linear', querySym: symbol, mt: 'futures', divisor: 1 },
          ...(MICRO_MEME_BASES.has(base) ? [{ category: 'linear' as const, querySym: `1000${base}USDT`, mt: 'futures' as MarketType, divisor: 1000 }] : []),
        ];

  let sawNetworkErr = false;
  for (const att of attempts) {
    const path = `/v5/market/kline?category=${att.category}&symbol=${encodeURIComponent(att.querySym)}&interval=${bybitInt}&limit=${limit}`;
    const url = resolveEndpoint('https://api.bybit.com', '/proxy/bybit', path);
    try {
      const res = await httpRequest<{ retCode?: number; retMsg?: string; result?: { list?: unknown[] } }>({
        url,
        timeoutMs: REQ_TIMEOUT_MS,
      });
      if (res.ok && res.data?.retCode === 0 && Array.isArray(res.data?.result?.list)) {
        const candles = scaleCandles(normalizeOhlcvArray(res.data.result.list), att.divisor);
        if (candles.length >= Math.min(2, limit)) {
          return { candles, marketTypeUsed: att.mt };
        }
        continue;
      }
      if (isHttpSymbolError(res.status, res.data)) continue;
      sawNetworkErr = true;
    } catch {
      sawNetworkErr = true;
    }
  }
  throw new ProviderError('Bybit unavailable', sawNetworkErr ? 'network' : 'not_found');
}

async function fetchBinanceKlines(
  symbol: string,
  interval: CandleInterval,
  limit: number,
  marketType: MarketType
): Promise<{ candles: Candle[]; marketTypeUsed: MarketType }> {
  const base = baseAsset(symbol);
  const attempts: Array<{ native: string; proxy: string; ep: string; querySym: string; mt: MarketType; divisor: number }> =
    marketType === 'futures'
      ? [
          { native: 'https://fapi.binance.com', proxy: '/proxy/binance-futures', ep: '/fapi/v1/klines', querySym: symbol, mt: 'futures', divisor: 1 },
          ...(MICRO_MEME_BASES.has(base)
            ? [{ native: 'https://fapi.binance.com', proxy: '/proxy/binance-futures', ep: '/fapi/v1/klines', querySym: `1000${base}USDT`, mt: 'futures' as MarketType, divisor: 1000 }]
            : []),
          { native: 'https://data-api.binance.vision', proxy: '/proxy/binance-data', ep: '/api/v3/klines', querySym: symbol, mt: 'spot', divisor: 1 },
        ]
      : [
          { native: 'https://data-api.binance.vision', proxy: '/proxy/binance-data', ep: '/api/v3/klines', querySym: symbol, mt: 'spot', divisor: 1 },
          { native: 'https://fapi.binance.com', proxy: '/proxy/binance-futures', ep: '/fapi/v1/klines', querySym: symbol, mt: 'futures', divisor: 1 },
        ];

  let sawNetworkErr = false;
  for (const att of attempts) {
    const path = `${att.ep}?symbol=${encodeURIComponent(att.querySym)}&interval=${interval}&limit=${limit}`;
    const url = resolveEndpoint(att.native, att.proxy, path);
    try {
      const res = await httpRequest<unknown>({ url, timeoutMs: REQ_TIMEOUT_MS });
      if (res.ok && Array.isArray(res.data)) {
        const candles = scaleCandles(normalizeOhlcvArray(res.data), att.divisor);
        if (candles.length >= Math.min(2, limit)) {
          return { candles, marketTypeUsed: att.mt };
        }
        continue;
      }
      if (isHttpSymbolError(res.status, res.data)) continue;
      sawNetworkErr = true;
    } catch {
      sawNetworkErr = true;
    }
  }
  throw new ProviderError('Binance unavailable', sawNetworkErr ? 'network' : 'not_found');
}

async function fetchOkxKlines(
  symbol: string,
  interval: CandleInterval,
  limit: number,
  marketType: MarketType
): Promise<{ candles: Candle[]; marketTypeUsed: MarketType }> {
  const base = baseAsset(symbol);
  const bar = OKX_INTERVAL[interval];
  const capped = Math.min(limit, 300);
  const attempts: Array<{ instId: string; mt: MarketType }> =
    marketType === 'futures'
      ? [
          { instId: `${base}-USDT-SWAP`, mt: 'futures' },
          { instId: `${base}-USDT`, mt: 'spot' },
        ]
      : [
          { instId: `${base}-USDT`, mt: 'spot' },
          { instId: `${base}-USDT-SWAP`, mt: 'futures' },
        ];

  let sawNetworkErr = false;
  for (const att of attempts) {
    const path = `/api/v5/market/candles?instId=${encodeURIComponent(att.instId)}&bar=${bar}&limit=${capped}`;
    const url = resolveEndpoint('https://www.okx.com', '/proxy/okx', path);
    try {
      const res = await httpRequest<{ code?: string; msg?: string; data?: unknown[] }>({
        url,
        timeoutMs: REQ_TIMEOUT_MS,
      });
      if (res.ok && res.data?.code === '0' && Array.isArray(res.data?.data)) {
        const candles = normalizeOhlcvArray(res.data.data);
        if (candles.length >= Math.min(2, limit)) {
          return { candles, marketTypeUsed: att.mt };
        }
        continue;
      }
      if (isHttpSymbolError(res.status, res.data)) continue;
      sawNetworkErr = true;
    } catch {
      sawNetworkErr = true;
    }
  }
  throw new ProviderError('OKX unavailable', sawNetworkErr ? 'network' : 'not_found');
}

async function fetchKucoinKlines(
  symbol: string,
  interval: CandleInterval,
  limit: number
): Promise<{ candles: Candle[]; marketTypeUsed: MarketType }> {
  const base = baseAsset(symbol);
  const type = KUCOIN_INTERVAL[interval];
  const nowSec = Math.floor(Date.now() / 1000);
  const startAt = nowSec - (limit + 5) * INTERVAL_SECONDS[interval];
  const path = `/api/v1/market/candles?type=${type}&symbol=${encodeURIComponent(`${base}-USDT`)}&startAt=${startAt}&endAt=${nowSec}`;
  const url = resolveEndpoint('https://api.kucoin.com', '/proxy/kucoin', path);
  try {
    const res = await httpRequest<{ code?: string; msg?: string; data?: unknown[] }>({
      url,
      timeoutMs: REQ_TIMEOUT_MS,
    });
    if (res.ok && res.data?.code === '200000' && Array.isArray(res.data?.data)) {
      const candles = normalizeOhlcvArray(res.data.data, true, true);
      if (candles.length >= Math.min(2, limit)) {
        return { candles: candles.slice(-limit), marketTypeUsed: 'spot' };
      }
      throw new ProviderError('KuCoin empty', 'not_found');
    }
    throw new ProviderError('KuCoin error', isHttpSymbolError(res.status, res.data) ? 'not_found' : 'network');
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    throw new ProviderError('KuCoin network', 'network');
  }
}

async function fetchMexcKlines(
  symbol: string,
  interval: CandleInterval,
  limit: number
): Promise<{ candles: Candle[]; marketTypeUsed: MarketType }> {
  const mexcInt = MEXC_INTERVAL[interval];
  const path = `/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${mexcInt}&limit=${limit}`;
  const url = resolveEndpoint('https://api.mexc.com', '/proxy/mexc', path);
  try {
    const res = await httpRequest<unknown>({ url, timeoutMs: REQ_TIMEOUT_MS });
    if (res.ok && Array.isArray(res.data)) {
      const candles = normalizeOhlcvArray(res.data);
      if (candles.length >= Math.min(2, limit)) {
        return { candles, marketTypeUsed: 'spot' };
      }
      throw new ProviderError('MEXC empty', 'not_found');
    }
    throw new ProviderError('MEXC error', isHttpSymbolError(res.status, res.data) ? 'not_found' : 'network');
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    throw new ProviderError('MEXC network', 'network');
  }
}

async function fetchFromProvider(
  provider: MarketProviderId,
  symbol: string,
  interval: CandleInterval,
  limit: number,
  marketType: MarketType
): Promise<{ candles: Candle[]; marketTypeUsed: MarketType }> {
  switch (provider) {
    case 'toobit':
      return fetchToobitKlines(symbol, interval, limit, marketType);
    case 'bybit':
      return fetchBybitKlines(symbol, interval, limit, marketType);
    case 'binance':
      return fetchBinanceKlines(symbol, interval, limit, marketType);
    case 'okx':
      return fetchOkxKlines(symbol, interval, limit, marketType);
    case 'kucoin':
      return fetchKucoinKlines(symbol, interval, limit);
    case 'mexc':
      return fetchMexcKlines(symbol, interval, limit);
  }
}

function getProviderOrder(mode: DataSourceMode, preferredExchange: ExchangeId): MarketProviderId[] {
  const first: MarketProviderId = mode === 'auto' || mode === 'simulated' ? preferredExchange : mode;
  return [first, ...ALL_PROVIDERS.filter((p) => p !== first)];
}

/**
 * Optional lightweight live futures funding rate lookup for crowding analysis.
 */
export async function fetchFundingRate(
  symbol: string,
  source: DataSourceOrigin
): Promise<number | undefined> {
  if (source === 'simulated') return undefined;
  const base = baseAsset(symbol.toUpperCase());
  try {
    if (source === 'toobit') {
      const url = resolveEndpoint(
        'https://api.toobit.com',
        '/proxy/toobit',
        `/api/v1/futures/fundingRate?symbol=${encodeURIComponent(`${base}-SWAP-USDT`)}`
      );
      const res = await httpRequest<unknown>({ url, timeoutMs: 3500 });
      if (res.ok) {
        const row = Array.isArray(res.data) ? (res.data[0] as Record<string, unknown>) : (res.data as Record<string, unknown>);
        const val = Number(row?.rate ?? row?.fundingRate);
        if (Number.isFinite(val)) return val;
      }
    } else if (source === 'bybit') {
      const url = resolveEndpoint(
        'https://api.bybit.com',
        '/proxy/bybit',
        `/v5/market/tickers?category=linear&symbol=${encodeURIComponent(symbol.toUpperCase())}`
      );
      const res = await httpRequest<{ retCode?: number; result?: { list?: Array<{ fundingRate?: string }> } }>({
        url,
        timeoutMs: 3500,
      });
      const val = Number(res.data?.result?.list?.[0]?.fundingRate);
      if (res.ok && Number.isFinite(val)) return val;
    } else if (source === 'binance') {
      const url = resolveEndpoint(
        'https://fapi.binance.com',
        '/proxy/binance-futures',
        `/fapi/v1/premiumIndex?symbol=${encodeURIComponent(symbol.toUpperCase())}`
      );
      const res = await httpRequest<{ lastFundingRate?: string }>({ url, timeoutMs: 3500 });
      const val = Number(res.data?.lastFundingRate);
      if (res.ok && Number.isFinite(val)) return val;
    }
  } catch {
    // optional enhancement; ignore failure
  }
  return undefined;
}

const microCache = new Map<string, { ts: number; data: unknown }>();
const prevOiBySymbol = new Map<string, { ts: number; oi: number }>();
const MICRO_TTL_MS = 30_000;

function computeWeightedOrderBook(
  bidsRaw: Array<[string | number, string | number]>,
  asksRaw: Array<[string | number, string | number]>,
  source: MarketProviderId
): OrderBookSnapshot | undefined {
  const bids = bidsRaw
    .map(([p, q]) => [Number(p), Number(q)] as const)
    .filter(([p, q]) => p > 0 && q > 0)
    .sort((a, b) => b[0] - a[0])
    .slice(0, 20);
  const asks = asksRaw
    .map(([p, q]) => [Number(p), Number(q)] as const)
    .filter(([p, q]) => p > 0 && q > 0)
    .sort((a, b) => a[0] - b[0])
    .slice(0, 20);
  if (bids.length === 0 || asks.length === 0) return undefined;

  const bestBid = bids[0][0];
  const bestAsk = asks[0][0];
  if (bestAsk <= bestBid) return undefined;
  const mid = (bestBid + bestAsk) / 2;
  const spreadBps = ((bestAsk - bestBid) / mid) * 10_000;

  // Distance-decay weighted notional with anti-spoofing single-level cap (35% of side total)
  const scoreSide = (levels: ReadonlyArray<readonly [number, number]>) => {
    const raw = levels.map(([p, q]) => {
      const distBps = (Math.abs(p - mid) / mid) * 10_000;
      const decay = Math.exp(-distBps / 18);
      return p * q * decay;
    });
    const totalRaw = raw.reduce((a, b) => a + b, 0);
    if (totalRaw <= 0) return { weighted: 0, hasWall: false };
    const cap = totalRaw * 0.35;
    let weighted = 0;
    let hasWall = false;
    for (let i = 0; i < raw.length; i++) {
      if (i < 6 && raw[i] > cap) hasWall = true;
      weighted += Math.min(raw[i], cap);
    }
    return { weighted, hasWall };
  };

  const b = scoreSide(bids);
  const a = scoreSide(asks);
  const denom = b.weighted + a.weighted;
  const weightedObi = denom > 0 ? (b.weighted - a.weighted) / denom : 0;

  return {
    bestBid,
    bestAsk,
    spreadBps: Number(spreadBps.toFixed(2)),
    weightedObi: Number(weightedObi.toFixed(3)),
    bidWallNear: b.hasWall,
    askWallNear: a.hasWall,
    source,
    updatedAt: Date.now(),
  };
}

/**
 * Best-effort public L2 order book snapshot (top 20 levels) for distance-decayed OBI & spread.
 * Cached for 30s per symbol and never throws or blocks candle analysis.
 */
export async function fetchOrderBookSnapshot(
  symbol: string,
  source: DataSourceOrigin,
  marketType: MarketType = 'futures'
): Promise<OrderBookSnapshot | undefined> {
  if (source === 'simulated') return undefined;
  const upper = symbol.toUpperCase();
  const base = baseAsset(upper);
  const key = `ob:${source}:${marketType}:${upper}`;
  const cached = microCache.get(key);
  if (cached && Date.now() - cached.ts < MICRO_TTL_MS) {
    return cached.data as OrderBookSnapshot | undefined;
  }

  let snap: OrderBookSnapshot | undefined;
  try {
    if (source === 'toobit') {
      const sym = marketType === 'futures' ? `${base}-SWAP-USDT` : upper;
      const url = resolveEndpoint(
        'https://api.toobit.com',
        '/proxy/toobit',
        `/quote/v1/depth?symbol=${encodeURIComponent(sym)}&limit=20`
      );
      const res = await httpRequest<{ b?: Array<[string, string]>; a?: Array<[string, string]>; bids?: Array<[string, string]>; asks?: Array<[string, string]> }>({
        url,
        timeoutMs: 3200,
      });
      if (res.ok && res.data) {
        snap = computeWeightedOrderBook(res.data.b ?? res.data.bids ?? [], res.data.a ?? res.data.asks ?? [], 'toobit');
      }
    } else if (source === 'bybit') {
      const cat = marketType === 'futures' ? 'linear' : 'spot';
      const url = resolveEndpoint(
        'https://api.bybit.com',
        '/proxy/bybit',
        `/v5/market/orderbook?category=${cat}&symbol=${encodeURIComponent(upper)}&limit=25`
      );
      const res = await httpRequest<{ result?: { b?: Array<[string, string]>; a?: Array<[string, string]> } }>({
        url,
        timeoutMs: 3200,
      });
      if (res.ok && res.data?.result) {
        snap = computeWeightedOrderBook(res.data.result.b ?? [], res.data.result.a ?? [], 'bybit');
      }
    } else if (source === 'binance') {
      const url =
        marketType === 'futures'
          ? resolveEndpoint('https://fapi.binance.com', '/proxy/binance-futures', `/fapi/v1/depth?symbol=${encodeURIComponent(upper)}&limit=20`)
          : resolveEndpoint('https://api.binance.com', '/proxy/binance', `/api/v3/depth?symbol=${encodeURIComponent(upper)}&limit=20`);
      const res = await httpRequest<{ bids?: Array<[string, string]>; asks?: Array<[string, string]> }>({
        url,
        timeoutMs: 3200,
      });
      if (res.ok && res.data) {
        snap = computeWeightedOrderBook(res.data.bids ?? [], res.data.asks ?? [], 'binance');
      }
    } else if (source === 'okx') {
      const instId = marketType === 'futures' ? `${base}-USDT-SWAP` : `${base}-USDT`;
      const url = resolveEndpoint(
        'https://www.okx.com',
        '/proxy/okx',
        `/api/v5/market/books?instId=${encodeURIComponent(instId)}&sz=20`
      );
      const res = await httpRequest<{ data?: Array<{ bids?: Array<[string, string]>; asks?: Array<[string, string]> }> }>({
        url,
        timeoutMs: 3200,
      });
      const row = res.data?.data?.[0];
      if (res.ok && row) {
        snap = computeWeightedOrderBook(row.bids ?? [], row.asks ?? [], 'okx');
      }
    }
  } catch {
    snap = undefined;
  }

  microCache.set(key, { ts: Date.now(), data: snap });
  return snap;
}

/**
 * Best-effort public futures Open Interest + Global Long/Short Account Ratio snapshot.
 * Tracks previous OI in memory so `oiChangePct` is computed even on endpoints returning only latest OI.
 */
export async function fetchDerivativesSnapshot(
  symbol: string,
  source: DataSourceOrigin,
  fundingRate?: number
): Promise<DerivativesSnapshot | undefined> {
  if (source === 'simulated') return undefined;
  const upper = symbol.toUpperCase();
  const base = baseAsset(upper);
  const key = `drv:${source}:${upper}`;
  const cached = microCache.get(key);
  if (cached && Date.now() - cached.ts < MICRO_TTL_MS) {
    return cached.data as DerivativesSnapshot | undefined;
  }

  let openInterest: number | undefined;
  let oiChangePct: number | undefined;
  let longShortRatio: number | undefined;

  try {
    if (source === 'bybit') {
      const [oiRes, lsRes] = await Promise.all([
        httpRequest<{ result?: { list?: Array<{ openInterest?: string }> } }>({
          url: resolveEndpoint(
            'https://api.bybit.com',
            '/proxy/bybit',
            `/v5/market/open-interest?category=linear&symbol=${encodeURIComponent(upper)}&intervalTime=15min&limit=5`
          ),
          timeoutMs: 3200,
        }).catch(() => null),
        httpRequest<{ result?: { list?: Array<{ buyRatio?: string; sellRatio?: string }> } }>({
          url: resolveEndpoint(
            'https://api.bybit.com',
            '/proxy/bybit',
            `/v5/market/account-ratio?category=linear&symbol=${encodeURIComponent(upper)}&period=15min&limit=1`
          ),
          timeoutMs: 3200,
        }).catch(() => null),
      ]);
      const list = oiRes?.ok ? oiRes.data?.result?.list ?? [] : [];
      if (list.length >= 1) {
        const cur = Number(list[0].openInterest);
        if (Number.isFinite(cur) && cur > 0) openInterest = cur;
        const prev = Number(list[list.length - 1]?.openInterest);
        if (openInterest && Number.isFinite(prev) && prev > 0 && list.length >= 2) {
          oiChangePct = Number((((openInterest - prev) / prev) * 100).toFixed(2));
        }
      }
      const lsRow = lsRes?.ok ? lsRes.data?.result?.list?.[0] : undefined;
      if (lsRow) {
        const buy = Number(lsRow.buyRatio);
        const sell = Number(lsRow.sellRatio);
        if (Number.isFinite(buy) && Number.isFinite(sell) && sell > 0) {
          longShortRatio = Number((buy / sell).toFixed(2));
        }
      }
    } else if (source === 'toobit') {
      const swap = `${base}-SWAP-USDT`;
      const [oiRes, lsRes] = await Promise.all([
        httpRequest<{ openInterest?: string; oi?: string }>({
          url: resolveEndpoint(
            'https://api.toobit.com',
            '/proxy/toobit',
            `/quote/v1/openInterest?symbol=${encodeURIComponent(swap)}`
          ),
          timeoutMs: 3200,
        }).catch(() => null),
        httpRequest<Array<{ longShortRatio?: string; ratio?: string }>>({
          url: resolveEndpoint(
            'https://api.toobit.com',
            '/proxy/toobit',
            `/quote/v1/globalLongShortAccountRatio?symbol=${encodeURIComponent(swap)}&period=15m&limit=1`
          ),
          timeoutMs: 3200,
        }).catch(() => null),
      ]);
      if (oiRes?.ok && oiRes.data) {
        const cur = Number(oiRes.data.openInterest ?? oiRes.data.oi);
        if (Number.isFinite(cur) && cur > 0) openInterest = cur;
      }
      const lsRow = lsRes?.ok && Array.isArray(lsRes.data) ? lsRes.data[0] : undefined;
      const lsVal = Number(lsRow?.longShortRatio ?? lsRow?.ratio);
      if (Number.isFinite(lsVal) && lsVal > 0) longShortRatio = Number(lsVal.toFixed(2));
    } else if (source === 'binance') {
      const [oiRes, lsRes] = await Promise.all([
        httpRequest<{ openInterest?: string }>({
          url: resolveEndpoint(
            'https://fapi.binance.com',
            '/proxy/binance-futures',
            `/fapi/v1/openInterest?symbol=${encodeURIComponent(upper)}`
          ),
          timeoutMs: 3200,
        }).catch(() => null),
        httpRequest<Array<{ longShortRatio?: string }>>({
          url: resolveEndpoint(
            'https://fapi.binance.com',
            '/proxy/binance-futures',
            `/futures/data/globalLongShortAccountRatio?symbol=${encodeURIComponent(upper)}&period=15m&limit=1`
          ),
          timeoutMs: 3200,
        }).catch(() => null),
      ]);
      if (oiRes?.ok && oiRes.data) {
        const cur = Number(oiRes.data.openInterest);
        if (Number.isFinite(cur) && cur > 0) openInterest = cur;
      }
      const lsVal = Number(lsRes?.ok && Array.isArray(lsRes.data) ? lsRes.data[0]?.longShortRatio : NaN);
      if (Number.isFinite(lsVal) && lsVal > 0) longShortRatio = Number(lsVal.toFixed(2));
    } else if (source === 'okx') {
      const instId = `${base}-USDT-SWAP`;
      const oiRes = await httpRequest<{ data?: Array<{ oi?: string; oiCcy?: string }> }>({
        url: resolveEndpoint(
          'https://www.okx.com',
          '/proxy/okx',
          `/api/v5/public/open-interest?instType=SWAP&instId=${encodeURIComponent(instId)}`
        ),
        timeoutMs: 3200,
      }).catch(() => null);
      const row = oiRes?.ok ? oiRes.data?.data?.[0] : undefined;
      const cur = Number(row?.oiCcy ?? row?.oi);
      if (Number.isFinite(cur) && cur > 0) openInterest = cur;
    }
  } catch {
    // optional enhancement
  }

  // Fallback delta from previous cached OI sample when endpoint only returned latest point
  if (openInterest !== undefined) {
    const prev = prevOiBySymbol.get(upper);
    if (oiChangePct === undefined && prev && Date.now() - prev.ts >= 15_000 && prev.oi > 0) {
      oiChangePct = Number((((openInterest - prev.oi) / prev.oi) * 100).toFixed(2));
    }
    if (!prev || Date.now() - prev.ts >= 60_000) {
      prevOiBySymbol.set(upper, { ts: Date.now(), oi: openInterest });
    }
  }

  const snap: DerivativesSnapshot | undefined =
    openInterest !== undefined || longShortRatio !== undefined || fundingRate !== undefined
      ? { openInterest, oiChangePct, longShortRatio, fundingRate, source, updatedAt: Date.now() }
      : undefined;
  microCache.set(key, { ts: Date.now(), data: snap });
  return snap;
}

/**
 * Fetches exact live last price for Toobit (which uses field `p` on `/quote/v1/ticker/price`).
 */
export async function fetchToobitExactPrice(
  symbol: string,
  marketType: MarketType
): Promise<number | null> {
  const base = baseAsset(symbol);
  const ep =
    marketType === 'futures'
      ? `/quote/v1/contract/ticker/price?symbol=${encodeURIComponent(`${base}-SWAP-USDT`)}`
      : `/quote/v1/ticker/price?symbol=${encodeURIComponent(symbol)}`;
  try {
    const res = await httpRequest<unknown>({
      url: resolveEndpoint('https://api.toobit.com', '/proxy/toobit', ep),
      timeoutMs: 3500,
    });
    if (!res.ok || !res.data) return null;
    const row = Array.isArray(res.data)
      ? (res.data[0] as Record<string, unknown>)
      : (res.data as Record<string, unknown>);
    const px = Number(row?.p ?? row?.price ?? row?.c);
    return Number.isFinite(px) && px > 0 ? px : null;
  } catch {
    return null;
  }
}

// Deterministic seeded PRNG for explicit offline/simulated mode ONLY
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

export function getSimulatedCandles(symbol: string, interval: CandleInterval, limit = 220): Candle[] {
  const key = `${symbol}:${interval}`;
  const tfSec = INTERVAL_SECONDS[interval];
  const nowSec = Math.floor(Date.now() / 1000);
  const currentBucket = Math.floor(nowSec / tfSec) * tfSec;
  const profile = BASE_SIM_PRICES[symbol] ?? {
    price: Number((1.5 + (hashSeed(symbol) % 180) * 0.37).toFixed(3)),
    vol: 0.009,
    vol24: 250_000_000,
  };
  const scaleVol = profile.vol * Math.sqrt(tfSec / 900);

  const existing = simCache.get(key);
  if (existing && existing.length >= limit) {
    const cloned = existing.slice(-limit).map((c) => ({ ...c }));
    const last = cloned[cloned.length - 1];
    const shock = (Math.random() - 0.5) * 2 * scaleVol * 0.42;
    if (currentBucket > last.time) {
      const open = last.close;
      const close = Math.max(open * 0.5, open * (1 + shock));
      cloned.push({
        time: currentBucket,
        open,
        high: Math.max(open, close) * (1 + Math.random() * scaleVol * 0.25),
        low: Math.min(open, close) * (1 - Math.random() * scaleVol * 0.25),
        close,
        volume: (profile.vol24 / 96 / open) * (0.35 + Math.random() * 0.7),
      });
      if (cloned.length > limit) cloned.shift();
    } else {
      const nextClose = Math.max(last.open * 0.7, last.close * (1 + shock));
      last.close = nextClose;
      last.high = Math.max(last.high, nextClose);
      last.low = Math.min(last.low, nextClose);
      last.volume *= 1 + Math.random() * 0.04;
    }
    simCache.set(key, cloned);
    return cloned;
  }

  const rng = mulberry32(hashSeed(`${symbol}_${interval}_202612`));
  const gauss = () => {
    const u1 = Math.max(1e-7, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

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
    let drift = regimeDrift;
    if (i > limit - 35) {
      if (symbolBiasIdx === 0) drift = scaleVol * 0.22;
      else if (symbolBiasIdx === 1) drift = -scaleVol * 0.2;
      else drift = Math.sin(i * 0.45) * scaleVol * 0.08;
    }
    p = Math.max(profile.price * 0.35, p * Math.exp(drift + gauss() * scaleVol * 0.78));
    rawCloses.push(p);
  }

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
    candles.push({
      time: startTime + i * tfSec,
      open,
      high,
      low,
      close,
      volume: Math.max(baseVol * (0.55 + (body / (close * scaleVol + 1e-9)) * 0.9 + rng() * 0.7), 1),
    });
  }
  simCache.set(key, candles);
  return candles;
}

export interface FetchCandlesResult {
  candles: Candle[];
  source: DataSourceOrigin | null;
  marketTypeUsed: MarketType;
  errorFa?: string;
}

/**
 * Fetches OHLCV candles.
 * IMPORTANT: Never silently fabricates fake simulated prices when `mode !== 'simulated'`.
 * Simulated candles are ONLY returned when the user explicitly selects `simulated` mode.
 */
export async function fetchCandles(params: {
  symbol: string;
  timeframe: CandleInterval;
  mode: DataSourceMode;
  preferredExchange?: ExchangeId;
  marketType?: MarketType;
  limit?: number;
  ignoreCooldown?: boolean;
}): Promise<FetchCandlesResult> {
  const {
    symbol,
    timeframe,
    mode,
    preferredExchange = 'toobit',
    marketType = 'futures',
    limit = 220,
    ignoreCooldown = false,
  } = params;
  const upper = normalizeUserSymbolInput(symbol);
  if (!upper) {
    return { candles: [], source: null, marketTypeUsed: marketType, errorFa: 'نام ارز نامعتبر است.' };
  }

  if (mode === 'simulated') {
    return {
      candles: getSimulatedCandles(upper, timeframe, limit),
      source: 'simulated',
      marketTypeUsed: marketType,
    };
  }

  const order = getProviderOrder(mode, preferredExchange);
  const now = Date.now();
  let notFoundCount = 0;
  let networkErrCount = 0;

  for (const provider of order) {
    if (!ignoreCooldown && providerCooldownUntil[provider] > now) continue;
    try {
      const res = await fetchFromProvider(provider, upper, timeframe, limit, marketType);
      recordProviderSuccess(provider);
      // For Toobit primary scans, sync latest candle close with exact contract/spot price ticker if needed
      if (provider === 'toobit' && res.candles.length > 0 && limit >= 100) {
        const exact = await fetchToobitExactPrice(upper, res.marketTypeUsed);
        if (exact !== null) {
          const last = res.candles[res.candles.length - 1];
          // Only patch if within 15% of kline close (guards against mismatch)
          if (Math.abs(exact - last.close) / last.close < 0.15) {
            last.close = exact;
            last.high = Math.max(last.high, exact);
            last.low = Math.min(last.low, exact);
          }
        }
      }
      return { candles: res.candles, source: provider, marketTypeUsed: res.marketTypeUsed };
    } catch (err) {
      if (err instanceof ProviderError && err.kind === 'not_found') {
        notFoundCount += 1;
      } else {
        networkErrCount += 1;
        recordProviderNetworkFailure(provider);
      }
    }
  }

  // If all providers failed ONLY because of network errors, wait/return clean offline error
  const errorFa =
    networkErrCount === 0 && notFoundCount > 0
      ? `ارز ${upper} در صرافی‌های پشتیبانی‌شده (Toobit, Bybit, Binance, OKX, KuCoin, MEXC) پیدا نشد.`
      : `قیمت زنده ${upper} دریافت نشد (اینترنت یا فیلترشکن را بررسی کنید).`;

  return { candles: [], source: null, marketTypeUsed: marketType, errorFa };
}

export async function validateAndLookupSymbol(params: {
  rawInput: string;
  mode: DataSourceMode;
  preferredExchange: ExchangeId;
  marketType: MarketType;
}): Promise<
  | {
      ok: true;
      symbol: string;
      price: number;
      change24hPct: number;
      source: DataSourceOrigin;
      marketTypeUsed: MarketType;
    }
  | { ok: false; symbol: string; reasonFa: string }
> {
  const symbol = normalizeUserSymbolInput(params.rawInput);
  if (!symbol || symbol.length < 5) {
    return { ok: false, symbol: params.rawInput.trim().toUpperCase(), reasonFa: 'نماد معتبری وارد کنید (مثلاً PEPE یا AVAXUSDT).' };
  }

  const res = await fetchCandles({
    symbol,
    timeframe: '1h',
    mode: params.mode,
    preferredExchange: params.preferredExchange,
    marketType: params.marketType,
    limit: 26,
    ignoreCooldown: true,
  });

  if (!res.source || res.candles.length === 0) {
    return {
      ok: false,
      symbol,
      reasonFa: res.errorFa ?? `امکان دریافت قیمت واقعی ${symbol} نبود.`,
    };
  }

  const ticker = buildTickerFromCandles(symbol, res.candles, '1h', res.source, res.marketTypeUsed);
  return {
    ok: true,
    symbol,
    price: ticker.price,
    change24hPct: ticker.change24hPct,
    source: res.source,
    marketTypeUsed: res.marketTypeUsed,
  };
}

export function buildTickerFromCandles(
  symbol: string,
  candles: Candle[],
  interval: CandleInterval,
  source: DataSourceOrigin,
  marketTypeUsed: MarketType = 'futures',
  fundingRate?: number
): TickerInfo {
  const len = candles.length;
  const last = candles[len - 1];
  const barsIn24h = Math.min(len - 1, Math.round(86400 / INTERVAL_SECONDS[interval]));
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
    marketTypeUsed,
    fundingRate,
    updatedAt: Date.now(),
  };
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        results[idx] = await worker(items[idx], idx);
      }
    })
  );
  return results;
}
