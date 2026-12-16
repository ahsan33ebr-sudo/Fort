import type {
  ExchangeCredentials,
  ExchangeId,
  MarketType,
  RiskConfig,
} from '../types/trading';
import { priceDecimals } from '../utils/format';
import { hmacSha256Hex, httpRequest, resolveEndpoint } from './http';

export interface ConnectionTestResult {
  ok: boolean;
  messageFa: string;
  balanceUsdt?: number;
}

export interface PlaceOrderParams {
  exchange: ExchangeId;
  marketType: MarketType;
  credentials: ExchangeCredentials;
  symbol: string;
  side: 'LONG' | 'SHORT';
  entry: number;
  stopLoss: number;
  takeProfit: number;
  notionalUsdt: number;
  quantity: number;
  leverage: number;
  isMarket?: boolean;
}

export interface PlaceOrderResult {
  ok: boolean;
  orderId?: string;
  messageFa: string;
}

export function validatePreTradeSafety(params: {
  side: 'LONG' | 'SHORT';
  entry: number;
  stopLoss: number;
  takeProfits: number[];
  openCount: number;
  dailyLossPct: number;
  risk: RiskConfig;
  marketType: MarketType;
  isLive: boolean;
  /** Allows Paper/Demo mode to open every AI signal for full learning & auditing */
  bypassDemoLimits?: boolean;
}): { allowed: boolean; reasonFa?: string } {
  const {
    side,
    entry,
    stopLoss,
    takeProfits,
    openCount,
    dailyLossPct,
    risk,
    marketType,
    isLive,
    bypassDemoLimits = false,
  } = params;

  const enforceLimits = isLive || !bypassDemoLimits;
  if (enforceLimits && dailyLossPct >= risk.maxDailyLossPct) {
    return {
      allowed: false,
      reasonFa: `کلید اضطراری فعال شد: زیان روزانه (${dailyLossPct.toFixed(1)}%) به سقف مجاز (${risk.maxDailyLossPct}%) رسیده است.`,
    };
  }
  if (enforceLimits && openCount >= risk.maxOpenTrades) {
    return {
      allowed: false,
      reasonFa: `حداکثر تعداد معاملات همزمان (${risk.maxOpenTrades}) پر شده است.`,
    };
  }
  if (isLive && marketType === 'spot' && side === 'SHORT') {
    return {
      allowed: false,
      reasonFa: 'معامله فروش (SHORT) در حالت اسپات پشتیبانی نمی‌شود؛ بازار را روی فیوچرز (Futures) بگذارید.',
    };
  }
  const slValid = side === 'LONG' ? stopLoss < entry : stopLoss > entry;
  if (!slValid) {
    return { allowed: false, reasonFa: 'حد ضرر (SL) در جهت نامعتبر نسبت به نقطه ورود است.' };
  }
  if (takeProfits.length > 0) {
    const tpValid = side === 'LONG' ? takeProfits[0] > entry : takeProfits[0] < entry;
    if (!tpValid) {
      return { allowed: false, reasonFa: 'تارگت (TP1) در جهت نامعتبر نسبت به نقطه ورود است.' };
    }
  }
  return { allowed: true };
}

function toToobitSwapSymbol(symbol: string): string {
  const upper = symbol.toUpperCase();
  if (upper.includes('-SWAP-')) return upper;
  return upper.replace(/USDT$/, '-SWAP-USDT');
}

function formatQty(qty: number): string {
  if (qty >= 100) return qty.toFixed(1);
  if (qty >= 10) return qty.toFixed(2);
  if (qty >= 1) return qty.toFixed(3);
  return qty.toFixed(4);
}

function formatPx(px: number): string {
  return px.toFixed(priceDecimals(px));
}

function buildOrderedQuery(pairs: Array<[string, string | number]>): string {
  return pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
}

export async function testExchangeConnection(
  exchange: ExchangeId,
  marketType: MarketType,
  credentials: ExchangeCredentials
): Promise<ConnectionTestResult> {
  const { apiKey, apiSecret, testnet } = credentials;
  if (!apiKey.trim() || !apiSecret.trim()) {
    return { ok: false, messageFa: 'لطفاً هر دو فیلد API Key و API Secret را وارد کنید.' };
  }

  try {
    const ts = Date.now();
    if (exchange === 'toobit') {
      const qs = buildOrderedQuery([
        ['recvWindow', 5000],
        ['timestamp', ts],
      ]);
      const sig = await hmacSha256Hex(apiSecret.trim(), qs);
      const endpoint = marketType === 'futures' ? '/api/v1/futures/balance' : '/api/v1/account';
      const url = resolveEndpoint('https://api.toobit.com', '/proxy/toobit', `${endpoint}?${qs}&signature=${sig}`);
      const res = await httpRequest<unknown>({
        url,
        headers: { 'X-BB-APIKEY': apiKey.trim() },
        timeoutMs: 6000,
      });
      if (!res.ok) {
        return { ok: false, messageFa: `خطای اتصال به Toobit (کد ${res.status}): کلیدها یا دسترسی IP را بررسی کنید.` };
      }
      let usdt = 0;
      if (Array.isArray(res.data)) {
        const row = res.data.find((r: Record<string, unknown>) => r.asset === 'USDT' || r.coin === 'USDT');
        if (row) usdt = Number(row.availableBalance ?? row.balance ?? row.free ?? 0);
      } else if (res.data && typeof res.data === 'object') {
        const balances = (res.data as { balances?: Array<Record<string, unknown>> }).balances;
        const row = balances?.find((r) => r.asset === 'USDT');
        if (row) usdt = Number(row.free ?? 0);
      }
      return { ok: true, balanceUsdt: usdt, messageFa: `اتصال به Toobit برقرار شد! موجودی USDT: $${usdt.toFixed(2)}` };
    }

    if (exchange === 'binance') {
      const qs = buildOrderedQuery([
        ['recvWindow', 5000],
        ['timestamp', ts],
      ]);
      const sig = await hmacSha256Hex(apiSecret.trim(), qs);
      const isFut = marketType === 'futures';
      const nativeBase = isFut
        ? testnet
          ? 'https://testnet.binancefuture.com'
          : 'https://fapi.binance.com'
        : testnet
          ? 'https://testnet.binance.vision'
          : 'https://api.binance.com';
      const proxyBase = isFut
        ? testnet
          ? '/proxy/binance-futures-testnet'
          : '/proxy/binance-futures'
        : testnet
          ? '/proxy/binance-testnet'
          : '/proxy/binance';
      const path = isFut ? '/fapi/v2/balance' : '/api/v3/account';
      const url = resolveEndpoint(nativeBase, proxyBase, `${path}?${qs}&signature=${sig}`);
      const res = await httpRequest<unknown>({
        url,
        headers: { 'X-MBX-APIKEY': apiKey.trim() },
        timeoutMs: 6000,
      });
      if (!res.ok) {
        return { ok: false, messageFa: `خطای اتصال به Binance (کد ${res.status}).` };
      }
      let usdt = 0;
      if (Array.isArray(res.data)) {
        const row = res.data.find((r: Record<string, unknown>) => r.asset === 'USDT');
        if (row) usdt = Number(row.availableBalance ?? row.balance ?? 0);
      } else if (res.data && typeof res.data === 'object') {
        const balances = (res.data as { balances?: Array<Record<string, unknown>> }).balances;
        const row = balances?.find((r) => r.asset === 'USDT');
        if (row) usdt = Number(row.free ?? 0);
      }
      return {
        ok: true,
        balanceUsdt: usdt,
        messageFa: `اتصال به Binance${testnet ? ' (Testnet)' : ''} برقرار شد! موجودی: $${usdt.toFixed(2)}`,
      };
    }

    // Bybit v5
    const recvWindow = '5000';
    const qs = 'accountType=UNIFIED&coin=USDT';
    const payload = `${ts}${apiKey.trim()}${recvWindow}${qs}`;
    const sig = await hmacSha256Hex(apiSecret.trim(), payload);
    const nativeBase = testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
    const proxyBase = testnet ? '/proxy/bybit-testnet' : '/proxy/bybit';
    const url = resolveEndpoint(nativeBase, proxyBase, `/v5/account/wallet-balance?${qs}`);
    const res = await httpRequest<{
      retCode?: number;
      retMsg?: string;
      result?: { list?: Array<{ totalAvailableBalance?: string; totalWalletBalance?: string }> };
    }>({
      url,
      headers: {
        'X-BAPI-API-KEY': apiKey.trim(),
        'X-BAPI-TIMESTAMP': String(ts),
        'X-BAPI-RECV-WINDOW': recvWindow,
        'X-BAPI-SIGN': sig,
      },
      timeoutMs: 6000,
    });
    if (!res.ok || res.data?.retCode !== 0) {
      return {
        ok: false,
        messageFa: `خطای اتصال به Bybit: ${res.data?.retMsg ?? `HTTP ${res.status}`}`,
      };
    }
    const acct = res.data?.result?.list?.[0];
    const usdt = Number(acct?.totalAvailableBalance ?? acct?.totalWalletBalance ?? 0);
    return {
      ok: true,
      balanceUsdt: usdt,
      messageFa: `اتصال به Bybit${testnet ? ' (Testnet)' : ''} برقرار شد! موجودی: $${usdt.toFixed(2)}`,
    };
  } catch (err) {
    return {
      ok: false,
      messageFa: `عدم دسترسی به سرور صرافی (${err instanceof Error ? err.message : 'خطای شبکه'}).`,
    };
  }
}

export async function placeLiveExchangeOrder(params: PlaceOrderParams): Promise<PlaceOrderResult> {
  const {
    exchange,
    marketType,
    credentials,
    symbol,
    side,
    entry,
    stopLoss,
    takeProfit,
    notionalUsdt,
    quantity,
    isMarket = true,
  } = params;

  const { apiKey, apiSecret, testnet } = credentials;
  if (!apiKey.trim() || !apiSecret.trim()) {
    return { ok: false, messageFa: 'کلید API برای اجرای معامله واقعی تنظیم نشده است.' };
  }

  try {
    const ts = Date.now();
    const clientOrderId = `fort_${ts}_${Math.random().toString(36).slice(2, 6)}`;
    const orderSide = side === 'LONG' ? 'BUY' : 'SELL';

    if (exchange === 'toobit') {
      if (marketType === 'futures') {
        const pairs: Array<[string, string | number]> = [
          ['symbol', toToobitSwapSymbol(symbol)],
          ['side', orderSide],
          ['positionSide', side],
          ['type', isMarket ? 'MARKET' : 'LIMIT'],
          ['newClientOrderId', clientOrderId],
          ['valueQuantity', Math.max(5, notionalUsdt).toFixed(2)],
        ];
        if (!isMarket) {
          pairs.push(['price', formatPx(entry)], ['timeInForce', 'GTC']);
        }
        pairs.push(
          ['takeProfit', formatPx(takeProfit)],
          ['tpOrderType', 'MARKET'],
          ['tpTriggerBy', 'MARK_PRICE'],
          ['stopLoss', formatPx(stopLoss)],
          ['slOrderType', 'MARKET'],
          ['slTriggerBy', 'MARK_PRICE'],
          ['recvWindow', 5000],
          ['timestamp', ts]
        );
        const qs = buildOrderedQuery(pairs);
        const sig = await hmacSha256Hex(apiSecret.trim(), qs);
        const url = resolveEndpoint(
          'https://api.toobit.com',
          '/proxy/toobit',
          `/api/v2/futures/order?${qs}&signature=${sig}`
        );
        const res = await httpRequest<{ orderId?: string; msg?: string }>({
          url,
          method: 'POST',
          headers: { 'X-BB-APIKEY': apiKey.trim() },
          timeoutMs: 7000,
        });
        if (!res.ok) {
          return { ok: false, messageFa: `رد سفارش Toobit: ${res.data?.msg ?? `HTTP ${res.status}`}` };
        }
        return {
          ok: true,
          orderId: String(res.data?.orderId ?? clientOrderId),
          messageFa: `سفارش واقعی در Toobit با SL/TP ثبت شد (کد: ${res.data?.orderId ?? clientOrderId})`,
        };
      }

      // Toobit Spot
      const pairs: Array<[string, string | number]> = [
        ['symbol', symbol.toUpperCase()],
        ['side', orderSide],
        ['type', isMarket ? 'MARKET' : 'LIMIT'],
        ['newClientOrderId', clientOrderId],
        ['quantity', formatQty(quantity)],
      ];
      if (!isMarket) pairs.push(['price', formatPx(entry)], ['timeInForce', 'GTC']);
      pairs.push(['recvWindow', 5000], ['timestamp', ts]);
      const qs = buildOrderedQuery(pairs);
      const sig = await hmacSha256Hex(apiSecret.trim(), qs);
      const url = resolveEndpoint(
        'https://api.toobit.com',
        '/proxy/toobit',
        `/api/v1/spot/order?${qs}&signature=${sig}`
      );
      const res = await httpRequest<{ orderId?: string; msg?: string }>({
        url,
        method: 'POST',
        headers: { 'X-BB-APIKEY': apiKey.trim() },
        timeoutMs: 7000,
      });
      if (!res.ok) return { ok: false, messageFa: `رد سفارش اسپات Toobit: ${res.data?.msg ?? `HTTP ${res.status}`}` };
      return {
        ok: true,
        orderId: String(res.data?.orderId ?? clientOrderId),
        messageFa: `سفارش اسپات در Toobit ثبت شد.`,
      };
    }

    if (exchange === 'binance') {
      const isFut = marketType === 'futures';
      const nativeBase = isFut
        ? testnet
          ? 'https://testnet.binancefuture.com'
          : 'https://fapi.binance.com'
        : testnet
          ? 'https://testnet.binance.vision'
          : 'https://api.binance.com';
      const proxyBase = isFut
        ? testnet
          ? '/proxy/binance-futures-testnet'
          : '/proxy/binance-futures'
        : testnet
          ? '/proxy/binance-testnet'
          : '/proxy/binance';
      const path = isFut ? '/fapi/v1/order' : '/api/v3/order';
      const pairs: Array<[string, string | number]> = [
        ['symbol', symbol.toUpperCase()],
        ['side', orderSide],
        ['type', isMarket ? 'MARKET' : 'LIMIT'],
        ['quantity', formatQty(quantity)],
        ['newClientOrderId', clientOrderId],
      ];
      if (!isMarket) pairs.push(['price', formatPx(entry)], ['timeInForce', 'GTC']);
      pairs.push(['recvWindow', 5000], ['timestamp', ts]);
      const qs = buildOrderedQuery(pairs);
      const sig = await hmacSha256Hex(apiSecret.trim(), qs);
      const url = resolveEndpoint(nativeBase, proxyBase, `${path}?${qs}&signature=${sig}`);
      const res = await httpRequest<{ orderId?: number; msg?: string }>({
        url,
        method: 'POST',
        headers: { 'X-MBX-APIKEY': apiKey.trim() },
        timeoutMs: 7000,
      });
      if (!res.ok) return { ok: false, messageFa: `رد سفارش Binance: ${res.data?.msg ?? `HTTP ${res.status}`}` };

      // Attach bracket SL/TP for Binance Futures
      if (isFut) {
        const closeSide = side === 'LONG' ? 'SELL' : 'BUY';
        for (const [oType, stopPx] of [
          ['STOP_MARKET', stopLoss],
          ['TAKE_PROFIT_MARKET', takeProfit],
        ] as const) {
          const bTs = Date.now();
          const bQs = buildOrderedQuery([
            ['symbol', symbol.toUpperCase()],
            ['side', closeSide],
            ['type', oType],
            ['stopPrice', formatPx(stopPx)],
            ['closePosition', 'true'],
            ['recvWindow', 5000],
            ['timestamp', bTs],
          ]);
          const bSig = await hmacSha256Hex(apiSecret.trim(), bQs);
          await httpRequest({
            url: resolveEndpoint(nativeBase, proxyBase, `/fapi/v1/order?${bQs}&signature=${bSig}`),
            method: 'POST',
            headers: { 'X-MBX-APIKEY': apiKey.trim() },
            timeoutMs: 5000,
          }).catch(() => {});
        }
      }

      return {
        ok: true,
        orderId: String(res.data?.orderId ?? clientOrderId),
        messageFa: `سفارش در Binance${testnet ? ' (Testnet)' : ''} ثبت شد (کد: ${res.data?.orderId})`,
      };
    }

    // Bybit v5
    const recvWindow = '5000';
    const bodyObj: Record<string, unknown> = {
      category: marketType === 'futures' ? 'linear' : 'spot',
      symbol: symbol.toUpperCase(),
      side: side === 'LONG' ? 'Buy' : 'Sell',
      orderType: isMarket ? 'Market' : 'Limit',
      qty: formatQty(quantity),
      orderLinkId: clientOrderId,
    };
    if (!isMarket) {
      bodyObj.price = formatPx(entry);
      bodyObj.timeInForce = 'GTC';
    }
    if (marketType === 'futures') {
      bodyObj.takeProfit = formatPx(takeProfit);
      bodyObj.stopLoss = formatPx(stopLoss);
      bodyObj.tpTriggerBy = 'MarkPrice';
      bodyObj.slTriggerBy = 'MarkPrice';
    }
    const bodyStr = JSON.stringify(bodyObj);
    const sig = await hmacSha256Hex(apiSecret.trim(), `${ts}${apiKey.trim()}${recvWindow}${bodyStr}`);
    const nativeBase = testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
    const proxyBase = testnet ? '/proxy/bybit-testnet' : '/proxy/bybit';
    const url = resolveEndpoint(nativeBase, proxyBase, '/v5/order/create');
    const res = await httpRequest<{ retCode?: number; retMsg?: string; result?: { orderId?: string } }>({
      url,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-BAPI-API-KEY': apiKey.trim(),
        'X-BAPI-TIMESTAMP': String(ts),
        'X-BAPI-RECV-WINDOW': recvWindow,
        'X-BAPI-SIGN': sig,
      },
      body: bodyStr,
      timeoutMs: 7000,
    });
    if (!res.ok || res.data?.retCode !== 0) {
      return { ok: false, messageFa: `رد سفارش Bybit: ${res.data?.retMsg ?? `HTTP ${res.status}`}` };
    }
    return {
      ok: true,
      orderId: res.data?.result?.orderId ?? clientOrderId,
      messageFa: `سفارش در Bybit${testnet ? ' (Testnet)' : ''} ثبت شد (کد: ${res.data?.result?.orderId})`,
    };
  } catch (err) {
    return {
      ok: false,
      messageFa: `خطای شبکه هنگام ارسال سفارش (${err instanceof Error ? err.message : 'نامشخص'}).`,
    };
  }
}
