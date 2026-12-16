import {
  FACTOR_META,
  type AIBrainState,
  type AnalysisResult,
  type Candle,
  type DataSourceOrigin,
  type FactorId,
  type FactorResult,
  type SignalSide,
  type Timeframe,
} from '../types/trading';
import { clamp, priceDecimals } from '../utils/format';
import {
  adx,
  atr,
  bollingerBands,
  cci,
  ema,
  lastValid,
  macd,
  mfi,
  obv,
  rollingVwap,
  rsi,
  sma,
  stochRsi,
  supertrend,
} from './indicators';
import { calibrateConfidence } from './learner';
import { detectMarketRegime } from './regime';
import { analyzeCandlePatterns, analyzeMarketStructure, analyzeRsiDivergence } from './structure';

export function getHigherTimeframe(tf: Timeframe): Timeframe {
  switch (tf) {
    case '5m':
      return '15m';
    case '15m':
      return '1h';
    case '1h':
      return '4h';
    case '4h':
      return '4h';
  }
}

function roundPrice(value: number, refPrice: number): number {
  const dec = priceDecimals(refPrice);
  const factor = Math.pow(10, dec);
  return Math.round(value * factor) / factor;
}

function computeHigherTfBias(htfCandles: Candle[] | undefined, fallbackCandles: Candle[]): {
  score: number;
  summaryFa: string;
  metric: string;
} {
  const data = htfCandles && htfCandles.length >= 60 ? htfCandles : fallbackCandles;
  const closes = data.map((c) => c.close);
  const len = closes.length;
  const price = closes[len - 1];
  const e20 = lastValid(ema(closes, 20), price);
  const e50 = lastValid(ema(closes, 50), price);
  const e200 = lastValid(ema(closes, Math.min(200, len)), price);
  const st = supertrend(data, 10, 3);
  const stDir = st.direction[len - 1];
  const r = lastValid(rsi(closes, 14), 50);

  let score = 0;
  if (e20 > e50) score += 0.3;
  else score -= 0.3;
  if (price > e200) score += 0.2;
  else score -= 0.2;
  score += stDir * 0.3;
  score += clamp((r - 50) / 35, -0.25, 0.25);

  const clamped = clamp(score, -1, 1);
  const usedRealHtf = Boolean(htfCandles && htfCandles.length >= 60);
  const label =
    clamped >= 0.4
      ? 'تایم بالاتر صعودی قوی'
      : clamped >= 0.15
        ? 'تمایل تایم بالاتر صعودی'
        : clamped <= -0.4
          ? 'تایم بالاتر نزولی قوی'
          : clamped <= -0.15
            ? 'تمایل تایم بالاتر نزولی'
            : 'تایم بالاتر خنثی/رنج';

  return {
    score: clamped,
    summaryFa: usedRealHtf ? `${label} (EMA + Supertrend)` : `${label} (برآورد تایم فعلی)`,
    metric: clamped > 0.2 ? 'صعودی ↑' : clamped < -0.2 ? 'نزولی ↓' : 'خنثی',
  };
}

export interface AnalyzeOptions {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  htfCandles?: Candle[];
  source: DataSourceOrigin;
  brain: AIBrainState;
  minConfidence?: number;
  minRiskReward?: number;
  includeOverlays?: boolean;
}

export function analyzeMarket(options: AnalyzeOptions): AnalysisResult | null {
  const {
    symbol,
    timeframe,
    candles,
    htfCandles,
    source,
    brain,
    minConfidence = 60,
    minRiskReward = 1.4,
    includeOverlays = true,
  } = options;

  const len = candles.length;
  if (len < 60) return null;

  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume);
  const price = closes[len - 1];
  const prevPrice = closes[len - 2];

  const ema20Series = ema(closes, 20);
  const ema50Series = ema(closes, 50);
  const ema200Series = ema(closes, Math.min(200, len));
  const rsiSeries = rsi(closes, 14);
  const stochSeries = stochRsi(rsiSeries, 14, 3);
  const macdSeries = macd(closes, 12, 26, 9);
  const bbSeries = bollingerBands(closes, 20, 2);
  const atrSeries = atr(candles, 14);
  const adxSeries = adx(candles, 14);
  const stSeries = supertrend(candles, 10, 3);
  const vwapSeries = rollingVwap(candles, 48);
  const obvSeries = obv(candles);
  const mfiSeries = mfi(candles, 14);
  const cciSeries = cci(candles, 20);
  const volSma = sma(volumes, 20);

  const ema20 = lastValid(ema20Series, price);
  const ema20Prev = ema20Series[len - 4] ?? ema20;
  const ema50 = lastValid(ema50Series, price);
  const ema200 = lastValid(ema200Series, price);
  const rsi14 = lastValid(rsiSeries, 50);
  const rsiPrev = rsiSeries[len - 2] ?? rsi14;
  const stochK = lastValid(stochSeries, 50);
  const macdVal = lastValid(macdSeries.macd, 0);
  const macdSig = lastValid(macdSeries.signal, 0);
  const macdHist = lastValid(macdSeries.histogram, 0);
  const macdHistPrev = macdSeries.histogram[len - 2] ?? macdHist;
  const atr14 = Math.max(lastValid(atrSeries, price * 0.01), price * 0.0015);
  const atrPct = (atr14 / price) * 100;
  const adx14 = lastValid(adxSeries.adx, 18);
  const plusDI = lastValid(adxSeries.plusDI, 20);
  const minusDI = lastValid(adxSeries.minusDI, 20);
  const bbUpper = lastValid(bbSeries.upper, price * 1.02);
  const bbMiddle = lastValid(bbSeries.middle, price);
  const bbLower = lastValid(bbSeries.lower, price * 0.98);
  const bbWidthPct = lastValid(bbSeries.widthPct, 3);
  const bbPercentB = lastValid(bbSeries.percentB, 0.5);
  const stDir = stSeries.direction[len - 1];
  const stPrevDir = stSeries.direction[len - 2];
  const stVal = stSeries.value[len - 1];
  const vwap = vwapSeries[len - 1];
  const mfi14 = lastValid(mfiSeries, 50);
  const cci20 = lastValid(cciSeries, 0);
  const avgVol = lastValid(volSma, volumes[len - 1] || 1);
  const relativeVolume = avgVol > 0 ? volumes[len - 1] / avgVol : 1;

  // Median ATR% over recent 50 bars for regime volatility comparison
  const recentAtrs = atrSeries
    .slice(Math.max(0, len - 50))
    .map((v, i) => (v !== null ? (v / closes[Math.max(0, len - 50) + i]) * 100 : null))
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const medianAtrPct = recentAtrs.length > 0 ? recentAtrs[Math.floor(recentAtrs.length / 2)] : atrPct;

  const regimeRes = detectMarketRegime({
    adx: adx14,
    plusDI,
    minusDI,
    ema20,
    ema50,
    ema200,
    price,
    atrPct,
    bbWidthPct,
    medianAtrPct,
  });

  // 1. EMA Trend factor
  const emaSlopePct = ema20Prev > 0 ? ((ema20 - ema20Prev) / ema20Prev) * 100 : 0;
  let emaScore = 0;
  if (price > ema20 && ema20 > ema50 && ema50 > ema200) emaScore = 0.85;
  else if (price < ema20 && ema20 < ema50 && ema50 < ema200) emaScore = -0.85;
  else {
    emaScore += price > ema20 ? 0.25 : -0.25;
    emaScore += ema20 > ema50 ? 0.3 : -0.3;
    emaScore += price > ema200 ? 0.2 : -0.2;
  }
  emaScore += clamp(emaSlopePct * 0.25, -0.2, 0.2);
  // Penalize overextension too far from EMA20
  const distEma20Atr = (price - ema20) / atr14;
  if (Math.abs(distEma20Atr) > 2.6) {
    emaScore -= Math.sign(distEma20Atr) * clamp((Math.abs(distEma20Atr) - 2.6) * 0.2, 0, 0.4);
  }
  emaScore = clamp(emaScore, -1, 1);

  // 2. Multi-timeframe alignment factor
  const higherTimeframe = getHigherTimeframe(timeframe);
  const mtf = computeHigherTfBias(htfCandles, candles);

  // 3. MACD momentum factor
  const histNorm = clamp(macdHist / (atr14 * 0.35), -1, 1);
  const histAccel = macdHist - macdHistPrev;
  let macdScore = histNorm * 0.55;
  macdScore += macdVal > macdSig ? 0.22 : -0.22;
  macdScore += Math.sign(histAccel) * clamp(Math.abs(histAccel) / (atr14 * 0.15), 0, 0.28);
  macdScore += macdVal > 0 ? 0.08 : -0.08;
  macdScore = clamp(macdScore, -1, 1);

  // 4. Regime-aware RSI + StochRSI factor
  let rsiScore = 0;
  let rsiSummary = '';
  if (regimeRes.regime === 'RANGING') {
    if (rsi14 <= 32) rsiScore += clamp((38 - rsi14) / 14, 0.3, 0.85);
    else if (rsi14 >= 68) rsiScore -= clamp((rsi14 - 62) / 14, 0.3, 0.85);
    else rsiScore += clamp((50 - rsi14) / 30, -0.25, 0.25);

    if (stochK <= 22) rsiScore += 0.3;
    else if (stochK >= 78) rsiScore -= 0.3;
    rsiSummary =
      rsi14 <= 35
        ? 'اشباع فروش در بازار رنج (شانس برگشت صعودی)'
        : rsi14 >= 65
          ? 'اشباع خرید در بازار رنج (شانس اصلاح نزولی)'
          : 'در محدوده میانی بازار رنج';
  } else {
    // In trends, favor pullback continuations and avoid chasing extremes
    if (regimeRes.regime === 'TRENDING_UP') {
      if (rsi14 >= 40 && rsi14 <= 56 && rsi14 >= rsiPrev) rsiScore = 0.72;
      else if (rsi14 > 56 && rsi14 < 70) rsiScore = 0.42;
      else if (rsi14 >= 78) rsiScore = -0.35;
      else if (rsi14 < 35) rsiScore = -0.25;
      else rsiScore = 0.15;
    } else if (regimeRes.regime === 'TRENDING_DOWN') {
      if (rsi14 >= 44 && rsi14 <= 60 && rsi14 <= rsiPrev) rsiScore = -0.72;
      else if (rsi14 > 30 && rsi14 < 44) rsiScore = -0.42;
      else if (rsi14 <= 22) rsiScore = 0.35;
      else if (rsi14 > 65) rsiScore = 0.25;
      else rsiScore = -0.15;
    } else {
      rsiScore = clamp((50 - rsi14) / 22, -0.8, 0.8);
    }
    if (stochK < 20 && regimeRes.regime !== 'TRENDING_DOWN') rsiScore += 0.18;
    if (stochK > 80 && regimeRes.regime !== 'TRENDING_UP') rsiScore -= 0.18;
    rsiSummary = `تطبیق‌شده با ${regimeRes.labelFa} (Stoch: ${stochK.toFixed(0)})`;
  }
  rsiScore = clamp(rsiScore, -1, 1);

  // 5. RSI Divergence
  const div = analyzeRsiDivergence(candles, rsiSeries);

  // 6. Volatility Bands + Supertrend
  let volBandScore = stDir * 0.42;
  if (stDir !== stPrevDir) volBandScore += stDir * 0.32;
  const isSqueeze = bbWidthPct < 2.2;
  if (regimeRes.regime === 'RANGING') {
    if (bbPercentB <= 0.08) volBandScore += 0.55;
    else if (bbPercentB >= 0.92) volBandScore -= 0.55;
    else volBandScore += clamp((0.5 - bbPercentB) * 0.6, -0.3, 0.3);
  } else {
    if (bbPercentB > 0.85 && relativeVolume > 1.25 && price > prevPrice) volBandScore += 0.35;
    else if (bbPercentB < 0.15 && relativeVolume > 1.25 && price < prevPrice) volBandScore -= 0.35;
    else if (bbPercentB < 0.2 && regimeRes.regime === 'TRENDING_UP') volBandScore += 0.25;
    else if (bbPercentB > 0.8 && regimeRes.regime === 'TRENDING_DOWN') volBandScore -= 0.25;
  }
  volBandScore = clamp(volBandScore, -1, 1);

  // 7. Volume Flow, OBV, MFI, VWAP
  const obvLookback = Math.min(10, len - 1);
  const obvDelta = obvSeries[len - 1] - obvSeries[len - 1 - obvLookback];
  const obvSlope = avgVol > 0 ? clamp(obvDelta / (avgVol * obvLookback * 0.8), -1, 1) : 0;
  const vwapDiffAtr = clamp((price - vwap) / (atr14 * 1.8), -1, 1);
  const mfiNorm = clamp((mfi14 - 50) / 30, -1, 1);
  const cciNorm = clamp(cci20 / 160, -1, 1);
  let flowScore = obvSlope * 0.38 + vwapDiffAtr * 0.28 + mfiNorm * 0.2 + cciNorm * 0.14;
  if (relativeVolume >= 1.5) {
    flowScore += (price >= candles[len - 1].open ? 1 : -1) * 0.22;
  }
  flowScore = clamp(flowScore, -1, 1);

  // 8. Market Structure & Smart Money
  const structure = analyzeMarketStructure(candles, atr14);

  // 9. Candlestick Patterns
  const patterns = analyzeCandlePatterns(candles, avgVol);

  const rawFactors: Array<{ id: FactorId; score: number; summaryFa: string; metric: string }> = [
    {
      id: 'ema_trend',
      score: emaScore,
      summaryFa:
        emaScore > 0.45
          ? 'چیدمان صعودی EMA (20 > 50 > 200)'
          : emaScore < -0.45
            ? 'چیدمان نزولی EMA (20 < 50 < 200)'
            : 'EMAها در حال تقاطع یا تثبیت',
      metric: price >= ema50 ? `بالای EMA50` : `زیر EMA50`,
    },
    {
      id: 'mtf_alignment',
      score: mtf.score,
      summaryFa: mtf.summaryFa,
      metric: `${higherTimeframe}: ${mtf.metric}`,
    },
    {
      id: 'macd_momentum',
      score: macdScore,
      summaryFa:
        macdHist > 0
          ? histAccel > 0
            ? 'مومنتوم صعودی در حال تقویت'
            : 'مومنتوم مثبت با کاهش شتاب'
          : histAccel < 0
            ? 'فشار نزولی در حال تقویت'
            : 'فشار فروش در حال تضعیف',
      metric: macdHist >= 0 ? `+${macdHist.toFixed(price >= 100 ? 2 : 4)}` : macdHist.toFixed(price >= 100 ? 2 : 4),
    },
    {
      id: 'rsi_stoch',
      score: rsiScore,
      summaryFa: rsiSummary,
      metric: `RSI ${rsi14.toFixed(1)}`,
    },
    {
      id: 'divergence',
      score: div.score,
      summaryFa: div.summaryFa,
      metric: div.metric,
    },
    {
      id: 'volatility_bands',
      score: volBandScore,
      summaryFa: `${stDir === 1 ? 'سوپرترند صعودی' : 'سوپرترند نزولی'}${isSqueeze ? ' · فشردگی بولینگر' : ''}`,
      metric: `%B ${(bbPercentB * 100).toFixed(0)}%`,
    },
    {
      id: 'volume_flow',
      score: flowScore,
      summaryFa: `${price >= vwap ? 'بالای VWAP' : 'زیر VWAP'} · حجم ${relativeVolume.toFixed(1)}x میانگین`,
      metric: `MFI ${mfi14.toFixed(0)}`,
    },
    {
      id: 'market_structure',
      score: structure.score,
      summaryFa: structure.summaryFa,
      metric: structure.metric,
    },
    {
      id: 'candle_patterns',
      score: patterns.score,
      summaryFa: patterns.summaryFa,
      metric: patterns.metric,
    },
  ];

  const regimeWeights = brain.weights[regimeRes.regime];
  let weightedSum = 0;
  let weightTotal = 0;

  const factors: FactorResult[] = rawFactors.map((rf) => {
    const w = regimeWeights[rf.id] ?? 1;
    const contribution = rf.score * w;
    weightedSum += contribution;
    weightTotal += w;
    return {
      id: rf.id,
      labelFa: FACTOR_META[rf.id].labelFa,
      score: Number(rf.score.toFixed(3)),
      weight: Number(w.toFixed(2)),
      contribution: Number(contribution.toFixed(3)),
      summaryFa: rf.summaryFa,
      metric: rf.metric,
    };
  });

  const rawScore = weightTotal > 0 ? clamp(weightedSum / weightTotal, -1, 1) : 0;
  const candidateDir: 'LONG' | 'SHORT' = rawScore >= 0 ? 'LONG' : 'SHORT';
  const dirSign = candidateDir === 'LONG' ? 1 : -1;

  // Consensus among active factors (|score| >= 0.15)
  const activeFactors = factors.filter((f) => Math.abs(f.score) >= 0.15);
  const agreeing = activeFactors.filter((f) => f.score * dirSign > 0).length;
  const consensusPct =
    activeFactors.length > 0 ? Math.round((agreeing / activeFactors.length) * 100) : 50;

  let confidence = calibrateConfidence(Math.abs(rawScore), consensusPct, brain);

  const warningsFa: string[] = [];
  if (regimeRes.regime === 'HIGH_VOLATILITY') {
    confidence = Math.max(20, confidence - 5);
    warningsFa.push('نوسان بازار بالاست؛ اندازه پوزیشن و اهرم را با احتیاط انتخاب کنید.');
  }
  if (mtf.score * dirSign < -0.35 && regimeRes.regime !== 'RANGING') {
    confidence = Math.max(20, confidence - 6);
    warningsFa.push(`این جهت خلاف روند تایم‌فریم بالاتر (${higherTimeframe}) است.`);
  }
  if (consensusPct < 55) {
    warningsFa.push('اختلاف‌نظر بین اندیکاتورها زیاد است؛ بهتر است منتظر تأیید بمانید.');
  }
  if (Math.abs(distEma20Atr) > 2.5 && Math.sign(distEma20Atr) === dirSign) {
    warningsFa.push('قیمت نسبت به EMA20 کشیده شده؛ ورود روی پولبک کم‌ریسک‌تر است.');
  }
  if (adx14 < 15) {
    warningsFa.push('قدرت روند (ADX) پایین است و بازار در حالت کم‌رمق/رنج قرار دارد.');
  }

  // Structural + ATR Stop Loss & Take Profits
  const entry = roundPrice(price, price);
  const entryPad = atr14 * 0.2;
  const entryZone: [number, number] = [
    roundPrice(price - entryPad, price),
    roundPrice(price + entryPad, price),
  ];

  const baseSlMult = brain.slAtrMultiplier * (regimeRes.regime === 'HIGH_VOLATILITY' ? 1.2 : 1);
  const minSlDist = Math.max(price * 0.0045, atr14 * 1.0);
  const maxSlDist = Math.max(price * 0.065, atr14 * 3.1);

  let stopLoss: number;
  if (candidateDir === 'LONG') {
    let slDist = atr14 * baseSlMult;
    if (structure.nearestSupport !== null) {
      const structDist = price - structure.nearestSupport + atr14 * 0.35;
      if (structDist >= minSlDist * 0.9 && structDist <= maxSlDist) {
        slDist = structDist;
      }
    }
    slDist = clamp(slDist, minSlDist, maxSlDist);
    stopLoss = roundPrice(Math.max(price * 0.01, entry - slDist), price);
  } else {
    let slDist = atr14 * baseSlMult;
    if (structure.nearestResistance !== null) {
      const structDist = structure.nearestResistance - price + atr14 * 0.35;
      if (structDist >= minSlDist * 0.9 && structDist <= maxSlDist) {
        slDist = structDist;
      }
    }
    slDist = clamp(slDist, minSlDist, maxSlDist);
    stopLoss = roundPrice(entry + slDist, price);
  }

  const riskDist = Math.max(Math.abs(entry - stopLoss), price * 0.002);
  const slDistancePct = (riskDist / entry) * 100;

  const tpMults: [number, number, number] =
    regimeRes.regime === 'RANGING' ? [1.15, 1.8, 2.5] : [1.3, 2.2, 3.4];

  const takeProfits: [number, number, number] = [
    roundPrice(candidateDir === 'LONG' ? entry + riskDist * tpMults[0] : Math.max(price * 0.01, entry - riskDist * tpMults[0]), price),
    roundPrice(candidateDir === 'LONG' ? entry + riskDist * tpMults[1] : Math.max(price * 0.01, entry - riskDist * tpMults[1]), price),
    roundPrice(candidateDir === 'LONG' ? entry + riskDist * tpMults[2] : Math.max(price * 0.01, entry - riskDist * tpMults[2]), price),
  ];

  const rr1 = Number((Math.abs(takeProfits[0] - entry) / riskDist).toFixed(2));
  const rr2 = Number((Math.abs(takeProfits[1] - entry) / riskDist).toFixed(2));
  const rr3 = Number((Math.abs(takeProfits[2] - entry) / riskDist).toFixed(2));

  const effectiveThreshold = clamp(minConfidence + brain.adaptiveConfidenceBoost, 48, 86);
  let side: SignalSide = 'NEUTRAL';
  if (
    Math.abs(rawScore) >= 0.22 &&
    confidence >= effectiveThreshold &&
    consensusPct >= 55 &&
    rr2 >= minRiskReward
  ) {
    side = candidateDir;
  }

  // Top supporting reasons sorted by weighted contribution
  const reasonsFa = [...factors]
    .filter((f) => f.contribution * dirSign > 0.14)
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
    .slice(0, 4)
    .map((f) => `${f.labelFa}: ${f.summaryFa}`);

  if (reasonsFa.length === 0) {
    reasonsFa.push('بازار در وضعیت تعادل است و هنوز برتری قاطعی برای خریداران یا فروشندگان شکل نگرفته.');
  }

  return {
    symbol,
    timeframe,
    higherTimeframe,
    timestamp: Date.now(),
    source,
    price: entry,
    side,
    rawScore: Number(rawScore.toFixed(3)),
    confidence,
    consensusPct,
    regime: regimeRes.regime,
    regimeLabelFa: regimeRes.labelFa,
    regimeStrength: Number(regimeRes.strength.toFixed(2)),
    entry,
    entryZone,
    stopLoss,
    takeProfits,
    riskRewardTP1: rr1,
    riskRewardTP2: rr2,
    riskRewardTP3: rr3,
    slDistancePct: Number(slDistancePct.toFixed(2)),
    factors,
    indicators: {
      ema20,
      ema50,
      ema200,
      rsi14,
      stochK,
      macd: macdVal,
      macdSignal: macdSig,
      macdHist,
      adx14,
      plusDI,
      minusDI,
      atr14,
      atrPct,
      bbUpper,
      bbMiddle,
      bbLower,
      bbWidthPct,
      bbPercentB,
      vwap,
      mfi14,
      cci20,
      supertrendDir: stDir,
      supertrendValue: stVal,
      relativeVolume,
      obvSlope,
    },
    structureLabelFa: structure.labelFa,
    zones: structure.zones,
    patternsFa: patterns.patternsFa,
    divergenceFa: div.labelFa,
    reasonsFa,
    warningsFa,
    overlays: includeOverlays
      ? {
          ema20: ema20Series,
          ema50: ema50Series,
          ema200: ema200Series,
          bbUpper: bbSeries.upper,
          bbLower: bbSeries.lower,
        }
      : { ema20: [], ema50: [], ema200: [], bbUpper: [], bbLower: [] },
  };
}
