import {
  FACTOR_META,
  type AIBrainState,
  type AnalysisResult,
  type Candle,
  type CandleInterval,
  type CrossAssetContext,
  type DataSourceOrigin,
  type DerivativesSnapshot,
  type FactorFamily,
  type FactorId,
  type FactorResult,
  type MarketType,
  type OrderBookSnapshot,
  type SignalGrade,
  type SignalSide,
  type Timeframe,
} from '../types/trading';
import { clamp, priceDecimals } from '../utils/format';
import {
  adx,
  atr,
  bollingerBands,
  cci,
  computeIchimoku,
  cumulativeVolumeDelta,
  ema,
  keltnerChannels,
  lastValid,
  macd,
  mfi,
  obv,
  rollingVwap,
  rsi,
  sma,
  stochRsi,
  supertrend,
  volumeProfilePoc,
} from './indicators';
import { calibrateConfidence, getAdaptiveContextPenalty, migrateBrain } from './learner';
import { evaluateApexLayer, getArchetypeFactorMult } from './apexMicrostructure';
import { detectMarketRegime } from './regime';
import {
  analyzeCandlePatterns,
  analyzeFibonacciConfluence,
  analyzeLiquiditySweep,
  analyzeMarketStructure,
  analyzeRsiDivergence,
} from './structure';

export function getHigherTimeframe(tf: Timeframe): CandleInterval {
  switch (tf) {
    case '5m':
      return '15m';
    case '15m':
      return '1h';
    case '1h':
      return '4h';
    case '4h':
      return '1d';
  }
}

export function getMacroTimeframe(tf: Timeframe): CandleInterval {
  switch (tf) {
    case '5m':
      return '1h';
    case '15m':
      return '4h';
    case '1h':
      return '1d';
    case '4h':
      return '1d';
  }
}

export function gradeRank(grade: SignalGrade): number {
  switch (grade) {
    case 'A+':
      return 3;
    case 'A':
      return 2;
    case 'B':
      return 1;
    case 'C':
      return 0;
  }
}

function roundPrice(value: number, refPrice: number): number {
  const dec = priceDecimals(refPrice);
  const factor = Math.pow(10, dec);
  return Math.round(value * factor) / factor;
}

function scoreSingleTimeframeBias(data: Candle[] | undefined): number | null {
  if (!data || data.length < 50) return null;
  const closes = data.map((c) => c.close);
  const len = closes.length;
  const price = closes[len - 1];
  const e20 = lastValid(ema(closes, 20), price);
  const e50 = lastValid(ema(closes, 50), price);
  const e200 = lastValid(ema(closes, Math.min(200, len)), price);
  const st = supertrend(data, 10, 3);
  const stDir = st.direction[len - 1];
  const r = lastValid(rsi(closes, 14), 50);
  const d = adx(data, 14);
  const adxVal = lastValid(d.adx, 18);

  let score = 0;
  score += e20 > e50 ? 0.3 : -0.3;
  score += price > e200 ? 0.22 : -0.22;
  score += stDir * 0.28;
  score += clamp((r - 50) / 36, -0.2, 0.2);

  // Scale slightly by ADX trend conviction
  const adxScale = adxVal >= 22 ? 1.1 : adxVal < 15 ? 0.7 : 0.92;
  return clamp(score * adxScale, -1, 1);
}

function computeTripleTfBias(
  htfCandles: Candle[] | undefined,
  macroCandles: Candle[] | undefined,
  fallbackCandles: Candle[],
  htfLabel: CandleInterval,
  macroLabel: CandleInterval
): {
  score: number;
  htfScore: number;
  macroScore: number;
  summaryFa: string;
  metric: string;
  usedHigher: boolean;
} {
  const htfRaw = scoreSingleTimeframeBias(htfCandles);
  const macroRaw = scoreSingleTimeframeBias(macroCandles);
  const fb = scoreSingleTimeframeBias(fallbackCandles) ?? 0;

  const htfScore = htfRaw ?? fb * 0.8;
  const macroScore = macroRaw ?? htfScore;
  const combined =
    htfRaw !== null && macroRaw !== null
      ? htfScore * 0.52 + macroScore * 0.48
      : htfRaw !== null
        ? htfScore
        : fb * 0.65;

  const aligned = Math.sign(htfScore) === Math.sign(macroScore) && Math.abs(htfScore) > 0.2 && Math.abs(macroScore) > 0.2;
  const clamped = clamp(combined * (aligned ? 1.15 : 0.9), -1, 1);

  const dirWord = (v: number) => (v > 0.2 ? '↑' : v < -0.2 ? '↓' : '→');
  const label =
    clamped >= 0.45
      ? 'هر دو تایم بالاتر صعودی قوی'
      : clamped >= 0.18
        ? 'تمایل تایم‌های بالاتر صعودی'
        : clamped <= -0.45
          ? 'هر دو تایم بالاتر نزولی قوی'
          : clamped <= -0.18
            ? 'تمایل تایم‌های بالاتر نزولی'
            : 'تایم‌های بالاتر خنثی یا نامتقارن';

  return {
    score: clamped,
    htfScore,
    macroScore,
    summaryFa:
      htfRaw !== null
        ? `${label} (${htfLabel}${dirWord(htfScore)} / ${macroLabel}${dirWord(macroScore)})`
        : `${label} (برآورد داخلی)`,
    metric: `${htfLabel}${dirWord(htfScore)} ${macroLabel}${dirWord(macroScore)}`,
    usedHigher: htfRaw !== null,
  };
}

export interface AnalyzeOptions {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  htfCandles?: Candle[];
  macroCandles?: Candle[];
  source: DataSourceOrigin;
  marketTypeUsed?: MarketType;
  fundingRate?: number;
  orderBook?: OrderBookSnapshot;
  derivatives?: DerivativesSnapshot;
  crossAsset?: CrossAssetContext;
  brain: AIBrainState;
  minConfidence?: number;
  minRiskReward?: number;
  minSignalGrade?: SignalGrade;
  includeOverlays?: boolean;
}

export function analyzeMarket(options: AnalyzeOptions): AnalysisResult | null {
  const {
    symbol,
    timeframe,
    candles,
    htfCandles,
    macroCandles,
    source,
    marketTypeUsed = 'futures',
    fundingRate,
    orderBook,
    derivatives,
    crossAsset,
    minConfidence = 62,
    minRiskReward = 1.6,
    minSignalGrade = 'A',
    includeOverlays = true,
  } = options;

  const brain = migrateBrain(options.brain);
  const len = candles.length;
  if (len < 60) return null;

  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume);
  const lastCandle = candles[len - 1];
  const price = lastCandle.close;
  const prevPrice = closes[len - 2];

  const ema20Series = ema(closes, 20);
  const ema50Series = ema(closes, 50);
  const ema200Series = ema(closes, Math.min(200, len));
  const rsiSeries = rsi(closes, 14);
  const stochSeries = stochRsi(rsiSeries, 14, 3);
  const macdSeries = macd(closes, 12, 26, 9);
  const bbSeries = bollingerBands(closes, 20, 2);
  const kcSeries = keltnerChannels(candles, 20, 1.5);
  const atrSeries = atr(candles, 14);
  const adxSeries = adx(candles, 14);
  const stSeries = supertrend(candles, 10, 3);
  const vwapSeries = rollingVwap(candles, 48);
  const obvSeries = obv(candles);
  const cvdSeries = cumulativeVolumeDelta(candles);
  const mfiSeries = mfi(candles, 14);
  const cciSeries = cci(candles, 20);
  const volSma = sma(volumes, 20);
  const ichi = computeIchimoku(candles);
  const vp = volumeProfilePoc(candles, 24, 100);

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
  const atr14 = Math.max(lastValid(atrSeries, price * 0.01), price * 0.0012);
  const atrPct = (atr14 / price) * 100;
  const adx14 = lastValid(adxSeries.adx, 18);
  const plusDI = lastValid(adxSeries.plusDI, 20);
  const minusDI = lastValid(adxSeries.minusDI, 20);
  const bbUpper = lastValid(bbSeries.upper, price * 1.02);
  const bbMiddle = lastValid(bbSeries.middle, price);
  const bbLower = lastValid(bbSeries.lower, price * 0.98);
  const bbWidthPct = lastValid(bbSeries.widthPct, 3);
  const bbPercentB = lastValid(bbSeries.percentB, 0.5);
  const kcUpper = lastValid(kcSeries.upper, bbUpper);
  const kcLower = lastValid(kcSeries.lower, bbLower);
  const squeezeOn = bbUpper < kcUpper && bbLower > kcLower;
  const prevSqueezeOn =
    bbSeries.upper[len - 2] !== null &&
    kcSeries.upper[len - 2] !== null &&
    (bbSeries.upper[len - 2] as number) < (kcSeries.upper[len - 2] as number) &&
    (bbSeries.lower[len - 2] as number) > (kcSeries.lower[len - 2] as number);
  const squeezeFired = prevSqueezeOn && !squeezeOn;

  const stDir = stSeries.direction[len - 1];
  const stPrevDir = stSeries.direction[len - 2];
  const stVal = stSeries.value[len - 1];
  const vwap = vwapSeries[len - 1];
  const mfi14 = lastValid(mfiSeries, 50);
  const cci20 = lastValid(cciSeries, 0);
  const avgVol = lastValid(volSma, volumes[len - 1] || 1);
  const relativeVolume = avgVol > 0 ? volumes[len - 1] / avgVol : 1;

  // Median ATR% over recent 50 bars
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
  const distEma20Atr = (price - ema20) / atr14;
  if (Math.abs(distEma20Atr) > 2.4) {
    emaScore -= Math.sign(distEma20Atr) * clamp((Math.abs(distEma20Atr) - 2.4) * 0.25, 0, 0.5);
  }
  emaScore = clamp(emaScore, -1, 1);

  // 2. Triple-Timeframe Alignment (HTF + Macro)
  const higherTimeframe = getHigherTimeframe(timeframe);
  const macroTimeframe = getMacroTimeframe(timeframe);
  const mtf = computeTripleTfBias(htfCandles, macroCandles, candles, higherTimeframe, macroTimeframe);

  // 3. Ichimoku Cloud factor
  let ichiScore = 0;
  let ichiSummary = 'داده کافی برای ابر ایچیموکو نیست';
  let ichiMetric = '—';
  if (ichi.ready) {
    const cloudTop = Math.max(ichi.spanA, ichi.spanB);
    const cloudBot = Math.min(ichi.spanA, ichi.spanB);
    const aboveCloud = price > cloudTop;
    const belowCloud = price < cloudBot;
    if (aboveCloud) ichiScore += 0.38;
    else if (belowCloud) ichiScore -= 0.38;

    ichiScore += ichi.tenkan > ichi.kijun ? 0.24 : -0.24;
    ichiScore += ichi.futureSpanA > ichi.futureSpanB ? 0.18 : -0.18;
    ichiScore += ichi.chikouAbovePrice ? 0.2 : -0.2;
    if (!aboveCloud && !belowCloud) ichiScore *= 0.45; // Inside Kumo = choppy zone
    ichiScore = clamp(ichiScore, -1, 1);
    ichiSummary = aboveCloud
      ? `بالای ابر کومو · ${ichi.tenkan > ichi.kijun ? 'تقاطع TK صعودی' : 'TK خنثی'}`
      : belowCloud
        ? `زیر ابر کومو · ${ichi.tenkan < ichi.kijun ? 'تقاطع TK نزولی' : 'TK خنثی'}`
        : 'قیمت داخل ابر کومو (ناحیه تردید/رنج)';
    ichiMetric = aboveCloud ? 'بالای ابر' : belowCloud ? 'زیر ابر' : 'داخل ابر';
  }

  // 4. MACD Momentum
  const histNorm = clamp(macdHist / (atr14 * 0.35), -1, 1);
  const histAccel = macdHist - macdHistPrev;
  let macdScore = histNorm * 0.52;
  macdScore += macdVal > macdSig ? 0.22 : -0.22;
  macdScore += Math.sign(histAccel) * clamp(Math.abs(histAccel) / (atr14 * 0.15), 0, 0.28);
  macdScore += macdVal > 0 ? 0.08 : -0.08;
  macdScore = clamp(macdScore, -1, 1);

  // 5. Regime-aware RSI + StochRSI
  let rsiScore = 0;
  let rsiSummary = '';
  if (regimeRes.regime === 'RANGING') {
    if (rsi14 <= 32) rsiScore += clamp((38 - rsi14) / 14, 0.35, 0.85);
    else if (rsi14 >= 68) rsiScore -= clamp((rsi14 - 62) / 14, 0.35, 0.85);
    else rsiScore += clamp((50 - rsi14) / 30, -0.25, 0.25);

    if (stochK <= 20) rsiScore += 0.3;
    else if (stochK >= 80) rsiScore -= 0.3;
    rsiSummary =
      rsi14 <= 35
        ? 'اشباع فروش در بازار رنج (شانس برگشت صعودی)'
        : rsi14 >= 65
          ? 'اشباع خرید در بازار رنج (شانس اصلاح نزولی)'
          : 'در محدوده میانی بازار رنج';
  } else {
    if (regimeRes.regime === 'TRENDING_UP') {
      if (rsi14 >= 38 && rsi14 <= 56 && rsi14 >= rsiPrev) rsiScore = 0.76;
      else if (rsi14 > 56 && rsi14 < 69) rsiScore = 0.42;
      else if (rsi14 >= 77) rsiScore = -0.45;
      else if (rsi14 < 34) rsiScore = -0.2;
      else rsiScore = 0.12;
    } else if (regimeRes.regime === 'TRENDING_DOWN') {
      if (rsi14 >= 44 && rsi14 <= 62 && rsi14 <= rsiPrev) rsiScore = -0.76;
      else if (rsi14 > 31 && rsi14 < 44) rsiScore = -0.42;
      else if (rsi14 <= 23) rsiScore = 0.45;
      else if (rsi14 > 66) rsiScore = 0.2;
      else rsiScore = -0.12;
    } else {
      rsiScore = clamp((50 - rsi14) / 22, -0.8, 0.8);
    }
    if (stochK < 20 && regimeRes.regime !== 'TRENDING_DOWN') rsiScore += 0.18;
    if (stochK > 80 && regimeRes.regime !== 'TRENDING_UP') rsiScore -= 0.18;
    rsiSummary = `تطبیق‌شده با ${regimeRes.labelFa} (Stoch: ${stochK.toFixed(0)})`;
  }
  rsiScore = clamp(rsiScore, -1, 1);

  // 6. RSI Divergence
  const div = analyzeRsiDivergence(candles, rsiSeries);

  // 7. Bollinger, Keltner (TTM Squeeze) & Supertrend
  let volBandScore = stDir * 0.36;
  if (stDir !== stPrevDir) volBandScore += stDir * 0.3;
  if (squeezeFired) {
    const momDir = price >= bbMiddle && macdHist >= 0 ? 1 : price <= bbMiddle && macdHist <= 0 ? -1 : 0;
    volBandScore += momDir * 0.48;
  } else if (squeezeOn) {
    volBandScore *= 0.65; // Coiling before breakout
  }
  if (regimeRes.regime === 'RANGING') {
    if (bbPercentB <= 0.08) volBandScore += 0.5;
    else if (bbPercentB >= 0.92) volBandScore -= 0.5;
    else volBandScore += clamp((0.5 - bbPercentB) * 0.5, -0.25, 0.25);
  } else {
    if (bbPercentB > 0.85 && relativeVolume > 1.25 && price > prevPrice) volBandScore += 0.3;
    else if (bbPercentB < 0.15 && relativeVolume > 1.25 && price < prevPrice) volBandScore -= 0.3;
    else if (bbPercentB < 0.22 && regimeRes.regime === 'TRENDING_UP') volBandScore += 0.25;
    else if (bbPercentB > 0.78 && regimeRes.regime === 'TRENDING_DOWN') volBandScore -= 0.25;
  }
  volBandScore = clamp(volBandScore, -1, 1);

  // 8. Volume Flow: CVD proxy + Volume Profile POC + OBV + VWAP + MFI + CCI
  const look = Math.min(10, len - 1);
  const obvSlope = avgVol > 0 ? clamp((obvSeries[len - 1] - obvSeries[len - 1 - look]) / (avgVol * look * 0.8), -1, 1) : 0;
  const cvdSlope = avgVol > 0 ? clamp((cvdSeries[len - 1] - cvdSeries[len - 1 - look]) / (avgVol * look * 0.6), -1, 1) : 0;
  const vwapDiffAtr = clamp((price - vwap) / (atr14 * 1.8), -1, 1);
  const pocDiffAtr = vp.poc > 0 ? clamp((price - vp.poc) / (atr14 * 2.0), -1, 1) : 0;
  const mfiNorm = clamp((mfi14 - 50) / 30, -1, 1);
  const cciNorm = clamp(cci20 / 160, -1, 1);
  let flowScore =
    cvdSlope * 0.32 + obvSlope * 0.22 + vwapDiffAtr * 0.18 + pocDiffAtr * 0.12 + mfiNorm * 0.1 + cciNorm * 0.06;
  if (relativeVolume >= 1.55) {
    flowScore += (price >= lastCandle.open ? 1 : -1) * 0.24;
  }
  flowScore = clamp(flowScore, -1, 1);

  // 9. Market Structure & Smart Money
  const structure = analyzeMarketStructure(candles, atr14);

  // 10. Liquidity Sweep (Wyckoff Spring / Upthrust)
  const sweep = analyzeLiquiditySweep(candles, atr14, avgVol);

  // 11. Fibonacci Golden Pocket / OTE Confluence
  const fib = analyzeFibonacciConfluence(candles, atr14);

  // 12. Candlestick Patterns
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
      metric: price >= ema50 ? 'بالای EMA50' : 'زیر EMA50',
    },
    {
      id: 'mtf_alignment',
      score: mtf.score,
      summaryFa: mtf.summaryFa,
      metric: mtf.metric,
    },
    {
      id: 'ichimoku_cloud',
      score: ichiScore,
      summaryFa: ichiSummary,
      metric: ichiMetric,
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
      metric: macdHist >= 0 ? 'مثبت ↑' : 'منفی ↓',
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
      summaryFa: `${stDir === 1 ? 'سوپرترند صعودی' : 'سوپرترند نزولی'}${
        squeezeFired ? ' · خروج انفجاری از TTM Squeeze!' : squeezeOn ? ' · فشردگی TTM Squeeze فعال' : ''
      }`,
      metric: squeezeFired ? 'Squeeze!' : squeezeOn ? 'فشرده' : `%B ${(bbPercentB * 100).toFixed(0)}%`,
    },
    {
      id: 'volume_flow',
      score: flowScore,
      summaryFa: `CVD ${cvdSlope >= 0 ? 'مثبت' : 'منفی'} · ${price >= vp.poc ? 'بالای' : 'زیر'} POC · حجم ${relativeVolume.toFixed(1)}x`,
      metric: `MFI ${mfi14.toFixed(0)}`,
    },
    {
      id: 'market_structure',
      score: structure.score,
      summaryFa: structure.summaryFa,
      metric: structure.metric,
    },
    {
      id: 'liquidity_sweep',
      score: sweep.score,
      summaryFa: sweep.summaryFa,
      metric: sweep.metric,
    },
    {
      id: 'fib_confluence',
      score: fib.score,
      summaryFa: fib.summaryFa,
      metric: fib.metric,
    },
    {
      id: 'candle_patterns',
      score: patterns.score,
      summaryFa: patterns.summaryFa,
      metric: patterns.metric,
    },
  ];

  // Fort APEX Layer: statistical physics (Hurst/Entropy/CHOP/GK), orderbook OBI, 4-quadrant OI, BTC cross-asset & session
  const apex = evaluateApexLayer({
    symbol,
    candles,
    cvdSlope,
    fundingRate,
    orderBook,
    derivatives,
    crossAsset,
  });

  rawFactors.push(
    { id: 'hurst_entropy', ...apex.hurstFactor },
    { id: 'orderbook_flow', ...apex.orderBookFactor },
    { id: 'derivatives_pressure', ...apex.derivativesFactor },
    { id: 'cross_asset_alpha', ...apex.crossAssetFactor }
  );

  const regimeWeights = brain.weights[regimeRes.regime];
  let weightedSum = 0;
  let weightTotal = 0;

  const factors: FactorResult[] = rawFactors.map((rf) => {
    const baseW = regimeWeights[rf.id] ?? 1;
    const archMult = getArchetypeFactorMult(apex.metrics.archetype, rf.id);
    const w = baseW * archMult;
    const contribution = rf.score * w;
    weightedSum += contribution;
    weightTotal += w;
    return {
      id: rf.id,
      family: FACTOR_META[rf.id].family,
      labelFa: FACTOR_META[rf.id].labelFa,
      score: Number(rf.score.toFixed(3)),
      weight: Number(w.toFixed(2)),
      contribution: Number(contribution.toFixed(3)),
      summaryFa: rf.summaryFa,
      metric: rf.metric,
    };
  });

  const rawScore = weightTotal > 0 ? clamp(weightedSum / weightTotal, -1, 1) : 0;
  const candidateSide: 'LONG' | 'SHORT' = rawScore >= 0 ? 'LONG' : 'SHORT';
  const dirSign = candidateSide === 'LONG' ? 1 : -1;

  // Consensus among active factors (|score| >= 0.14)
  const activeFactors = factors.filter((f) => Math.abs(f.score) >= 0.14);
  const agreeing = activeFactors.filter((f) => f.score * dirSign > 0).length;
  const consensusPct =
    activeFactors.length > 0 ? Math.round((agreeing / activeFactors.length) * 100) : 50;

  // Family diversity: count how many of the 5 independent families agree
  const familyTotals: Record<FactorFamily, number> = {
    trend: 0,
    momentum: 0,
    structure: 0,
    flow: 0,
    quant: 0,
  };
  for (const f of factors) {
    familyTotals[f.family] += f.contribution;
  }
  const familiesAgreed = (Object.values(familyTotals) as number[]).filter((v) => v * dirSign > 0.12).length;

  let confidence = calibrateConfidence(Math.abs(rawScore), consensusPct, brain);

  const warningsFa: string[] = [...apex.warningsFa];
  const filterReasonsFa: string[] = [];

  // Apply APEX session liquidity & entropy noise adjustments
  confidence += apex.sessionConfidenceDelta + apex.entropyPenalty;
  if (apex.metrics.predictabilityPct >= 66) confidence += 3;

  // Empirical crypto right-tail protection: shorting strongly right-skewed meme coins carries explosive squeeze risk
  if (candidateSide === 'SHORT' && apex.metrics.archetype === 'MEME_MICRO' && apex.metrics.skewness >= 0.85) {
    confidence -= 6;
    warningsFa.push(`میم‌کوین دارای چولگی مثبت شدید (Skew=${apex.metrics.skewness})؛ ریسک پامپ ناگهانی علیه شورت بالاست.`);
  }
  // Asymmetric BTC down-beta guard: warn/penalize longing high-down-beta alt while BTC drops
  if (
    candidateSide === 'LONG' &&
    crossAsset?.ready &&
    crossAsset.btcTrendDir === -1 &&
    crossAsset.btcBetaDown >= 1.25 &&
    crossAsset.idiosyncraticAlphaPct < 1.5
  ) {
    confidence -= 5;
  }

  // Bonus for strong independent reversal confluence (Liquidity Sweep + Divergence or Squeeze Fired)
  const hasReversalConfluence =
    sweep.score * dirSign >= 0.5 && (div.score * dirSign >= 0.45 || patterns.score * dirSign >= 0.4);
  if (hasReversalConfluence) confidence += 4;
  if (squeezeFired && relativeVolume >= 1.2) confidence += 3;
  if (familiesAgreed >= 4) confidence += familiesAgreed === 5 ? 5 : 3;

  // Funding rate crowding check (when futures funding rate is provided)
  if (fundingRate !== undefined && Number.isFinite(fundingRate)) {
    const frPct = fundingRate * 100;
    if (candidateSide === 'LONG' && frPct >= 0.06) {
      confidence -= 5;
      warningsFa.push(`فاندینگ‌ریت بسیار مثبت است (+${frPct.toFixed(3)}%)؛ ریسک لیکوئید لانگ‌ها بالاست.`);
    } else if (candidateSide === 'SHORT' && frPct <= -0.04) {
      confidence -= 5;
      warningsFa.push(`فاندینگ‌ریت بسیار منفی است (${frPct.toFixed(3)}%)؛ ریسک شورت‌اسکوییز وجود دارد.`);
    }
  }

  // Adaptive historical context adjustment (from learned symbol/regime stats)
  const ctxPenalty = getAdaptiveContextPenalty(brain, regimeRes.regime, symbol);
  confidence += ctxPenalty.delta;
  if (ctxPenalty.noteFa) warningsFa.push(ctxPenalty.noteFa);

  // Structural + ATR Stop Loss & Take Profits
  const entry = roundPrice(price, price);
  const entryPad = atr14 * 0.2;
  const entryZone: [number, number] = [
    roundPrice(Math.max(price * 0.01, price - entryPad), price),
    roundPrice(price + entryPad, price),
  ];

  const baseSlMult = brain.slAtrMultiplier * (regimeRes.regime === 'HIGH_VOLATILITY' ? 1.2 : 1);
  const minSlDist = Math.max(price * 0.0045, atr14 * 1.05);
  const maxSlDist = Math.max(price * 0.065, atr14 * 3.1);

  let stopLoss: number;
  if (candidateSide === 'LONG') {
    let slDist = atr14 * baseSlMult;
    if (sweep.score > 0.4 && sweep.sweptLevel !== null) {
      const sweepDist = price - sweep.sweptLevel + atr14 * 0.28;
      if (sweepDist >= minSlDist * 0.85 && sweepDist <= maxSlDist) slDist = sweepDist;
    } else if (structure.nearestSupport !== null) {
      const structDist = price - structure.nearestSupport + atr14 * 0.35;
      if (structDist >= minSlDist * 0.9 && structDist <= maxSlDist) slDist = structDist;
    }
    slDist = clamp(slDist, minSlDist, maxSlDist);
    stopLoss = roundPrice(Math.max(price * 0.0001, entry - slDist), price);
  } else {
    let slDist = atr14 * baseSlMult;
    if (sweep.score < -0.4 && sweep.sweptLevel !== null) {
      const sweepDist = sweep.sweptLevel - price + atr14 * 0.28;
      if (sweepDist >= minSlDist * 0.85 && sweepDist <= maxSlDist) slDist = sweepDist;
    } else if (structure.nearestResistance !== null) {
      const structDist = structure.nearestResistance - price + atr14 * 0.35;
      if (structDist >= minSlDist * 0.9 && structDist <= maxSlDist) slDist = structDist;
    }
    slDist = clamp(slDist, minSlDist, maxSlDist);
    stopLoss = roundPrice(entry + slDist, price);
  }

  const riskDist = Math.max(Math.abs(entry - stopLoss), price * 0.0015);
  const slDistancePct = (riskDist / entry) * 100;

  // Check if an opposing strong S/R wall blocks TP1 (< 0.85R clearance)
  const opposingWall = candidateSide === 'LONG' ? structure.nearestResistance : structure.nearestSupport;
  if (opposingWall !== null) {
    const wallDistR = Math.abs(opposingWall - entry) / riskDist;
    if (wallDistR < 0.85) {
      confidence -= 6;
      warningsFa.push(`سطح ${candidateSide === 'LONG' ? 'مقاومت' : 'حمایت'} مهمی در فاصله نزدیک (${wallDistR.toFixed(1)}R) قرار دارد.`);
    }
  }

  const archTpScale = apex.metrics.archetype === 'MEME_MICRO' ? 1.18 : 1.0;
  const baseTpMults: [number, number, number] =
    regimeRes.regime === 'RANGING' || apex.metrics.hurst <= 0.44
      ? [1.15, 1.75, 2.45]
      : apex.metrics.hurst >= 0.58
        ? [1.45, 2.6, 4.1]
        : [1.35, 2.3, 3.6];
  const tpMults: [number, number, number] = [
    baseTpMults[0] * archTpScale,
    baseTpMults[1] * archTpScale,
    baseTpMults[2] * archTpScale,
  ];

  const takeProfits: [number, number, number] = [
    roundPrice(
      candidateSide === 'LONG' ? entry + riskDist * tpMults[0] : Math.max(price * 0.0001, entry - riskDist * tpMults[0]),
      price
    ),
    roundPrice(
      candidateSide === 'LONG' ? entry + riskDist * tpMults[1] : Math.max(price * 0.0001, entry - riskDist * tpMults[1]),
      price
    ),
    roundPrice(
      candidateSide === 'LONG' ? entry + riskDist * tpMults[2] : Math.max(price * 0.0001, entry - riskDist * tpMults[2]),
      price
    ),
  ];

  const rr1 = Number((Math.abs(takeProfits[0] - entry) / riskDist).toFixed(2));
  const rr2 = Number((Math.abs(takeProfits[1] - entry) / riskDist).toFixed(2));
  const rr3 = Number((Math.abs(takeProfits[2] - entry) / riskDist).toFixed(2));

  // Quality Gatekeeper checks
  const isExhausted =
    (Math.abs(distEma20Atr) > 2.9 && Math.sign(distEma20Atr) === dirSign) ||
    (candidateSide === 'LONG' && rsi14 >= 78) ||
    (candidateSide === 'SHORT' && rsi14 <= 22);
  if (isExhausted) {
    confidence -= 8;
    warningsFa.push('قیمت بیش‌ازحد کشیده شده (اشباع)؛ ورود روی پولبک بسیار کم‌ریسک‌تر است.');
    filterReasonsFa.push('ورود روی کندل اشباع مسدود شد');
  }

  const severeMacroConflict =
    mtf.usedHigher && mtf.htfScore * dirSign <= -0.35 && mtf.macroScore * dirSign <= -0.35 && !hasReversalConfluence;
  if (severeMacroConflict) {
    confidence -= 9;
    warningsFa.push(`خلاف روند هر دو تایم بالاتر (${higherTimeframe} و ${macroTimeframe}) بدون الگوی بازگشتی قوی.`);
    filterReasonsFa.push('تضاد شدید با تایم‌فریم‌های بالاتر');
  } else if (mtf.usedHigher && mtf.score * dirSign < -0.25 && regimeRes.regime !== 'RANGING') {
    confidence -= 4;
    warningsFa.push(`تمایل تایم‌فریم بالاتر (${higherTimeframe}) هم‌جهت نیست.`);
  }

  if (regimeRes.regime === 'HIGH_VOLATILITY') {
    confidence -= 4;
    warningsFa.push('نوسان بازار بالاست؛ ریسک و اهرم را با احتیاط تنظیم کنید.');
  }

  if (familiesAgreed < 2 || (familiesAgreed < 3 && !hasReversalConfluence)) {
    filterReasonsFa.push(`تأیید خانواده‌های مستقل کم است (${familiesAgreed} از ۵)`);
  }
  if (consensusPct < 56) {
    warningsFa.push('اختلاف‌نظر بین ۱۶ ماژول زیاد است؛ بهتر است منتظر تأیید بمانید.');
    filterReasonsFa.push(`اجماع پایین (${consensusPct}%)`);
  }

  confidence = Math.round(clamp(confidence, 12, 95));

  // Assign Setup Grade (A+, A, B, C)
  let grade: SignalGrade = 'C';
  const macroFriendly = !mtf.usedHigher || mtf.score * dirSign >= 0.05 || hasReversalConfluence;
  if (
    !isExhausted &&
    !severeMacroConflict &&
    confidence >= 70 &&
    consensusPct >= 68 &&
    familiesAgreed >= 4 &&
    rr2 >= 1.9 &&
    macroFriendly
  ) {
    grade = 'A+';
  } else if (
    !isExhausted &&
    !severeMacroConflict &&
    confidence >= 62 &&
    consensusPct >= 60 &&
    familiesAgreed >= 3 &&
    rr2 >= 1.55
  ) {
    grade = 'A';
  } else if (
    !isExhausted &&
    !severeMacroConflict &&
    confidence >= 55 &&
    consensusPct >= 54 &&
    (familiesAgreed >= 3 || (familiesAgreed >= 2 && hasReversalConfluence)) &&
    rr2 >= 1.35
  ) {
    grade = 'B';
  }

  const effectiveThreshold = clamp(minConfidence + brain.adaptiveConfidenceBoost, 48, 86);
  const allowLowGradeC = minSignalGrade === 'C';
  let side: SignalSide = 'NEUTRAL';
  if (
    (filterReasonsFa.length === 0 || (allowLowGradeC && !isExhausted && familiesAgreed >= 2)) &&
    Math.abs(rawScore) >= (allowLowGradeC ? 0.14 : 0.19) &&
    confidence >= (allowLowGradeC ? Math.max(42, effectiveThreshold - 14) : effectiveThreshold) &&
    rr2 >= (allowLowGradeC ? Math.max(1.15, minRiskReward - 0.35) : minRiskReward) &&
    gradeRank(grade) >= gradeRank(minSignalGrade)
  ) {
    side = candidateSide;
  }

  const reasonsFa = [...factors]
    .filter((f) => f.contribution * dirSign > 0.14)
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
    .slice(0, 5)
    .map((f) => `${f.labelFa}: ${f.summaryFa}`);

  if (reasonsFa.length === 0) {
    reasonsFa.push('بازار در تعادل است و هنوز برتری قاطعی برای خریداران یا فروشندگان شکل نگرفته.');
  }

  return {
    symbol,
    timeframe,
    higherTimeframe,
    macroTimeframe,
    barTime: lastCandle.time,
    timestamp: Date.now(),
    source,
    marketTypeUsed,
    price: entry,
    side,
    candidateSide,
    grade,
    rawScore: Number(rawScore.toFixed(3)),
    confidence,
    consensusPct,
    familiesAgreed,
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
      squeezeOn,
      vwap,
      pocPrice: vp.poc,
      cvdSlope,
      mfi14,
      cci20,
      supertrendDir: stDir,
      supertrendValue: stVal,
      ichimokuTenkan: ichi.tenkan,
      ichimokuKijun: ichi.kijun,
      ichimokuSpanA: ichi.spanA,
      ichimokuSpanB: ichi.spanB,
      relativeVolume,
      obvSlope,
      fundingRate,
    },
    structureLabelFa: structure.labelFa,
    zones: structure.zones,
    patternsFa: patterns.patternsFa,
    divergenceFa: div.labelFa,
    sweepFa: sweep.labelFa,
    fibZoneFa: fib.zoneFa,
    reasonsFa,
    warningsFa,
    filterReasonsFa,
    apex: apex.metrics,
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
