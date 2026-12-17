import {
  FACTOR_META,
  REGIME_LABEL_FA,
  type AIBrainState,
  type AnalysisResult,
  type BucketStats,
  type CoinArchetype,
  type FactorId,
  type FactorStats,
  type LearningLesson,
  type MarketRegime,
  type ShadowSetup,
  type ShadowStats,
  type SignalGrade,
  type TrackedSignal,
  type TradingSessionId,
} from '../types/trading';
import { clamp, generateId, sigmoid } from '../utils/format';

export const ALL_FACTORS: FactorId[] = [
  'ema_trend',
  'mtf_alignment',
  'ichimoku_cloud',
  'macd_momentum',
  'rsi_stoch',
  'divergence',
  'volatility_bands',
  'volume_flow',
  'market_structure',
  'liquidity_sweep',
  'fib_confluence',
  'candle_patterns',
  'hurst_entropy',
  'orderbook_flow',
  'derivatives_pressure',
  'cross_asset_alpha',
];

export const ALL_REGIMES: MarketRegime[] = [
  'TRENDING_UP',
  'TRENDING_DOWN',
  'RANGING',
  'HIGH_VOLATILITY',
];

export const ALL_GRADES: SignalGrade[] = ['A+', 'A', 'B', 'C'];
export const ALL_ARCHETYPES: CoinArchetype[] = ['MAJOR', 'LARGE_ALT', 'MID_ALT', 'MEME_MICRO'];

export const BASE_WEIGHTS: Record<MarketRegime, Record<FactorId, number>> = {
  TRENDING_UP: {
    ema_trend: 1.22,
    mtf_alignment: 1.38,
    ichimoku_cloud: 1.08,
    macd_momentum: 0.98,
    rsi_stoch: 0.68,
    divergence: 0.8,
    volatility_bands: 0.9,
    volume_flow: 1.0,
    market_structure: 1.04,
    liquidity_sweep: 0.86,
    fib_confluence: 0.82,
    candle_patterns: 0.62,
    hurst_entropy: 1.2,
    orderbook_flow: 0.92,
    derivatives_pressure: 1.25,
    cross_asset_alpha: 1.25,
  },
  TRENDING_DOWN: {
    ema_trend: 1.22,
    mtf_alignment: 1.38,
    ichimoku_cloud: 1.08,
    macd_momentum: 0.98,
    rsi_stoch: 0.68,
    divergence: 0.8,
    volatility_bands: 0.9,
    volume_flow: 1.0,
    market_structure: 1.04,
    liquidity_sweep: 0.86,
    fib_confluence: 0.82,
    candle_patterns: 0.62,
    hurst_entropy: 1.2,
    orderbook_flow: 0.92,
    derivatives_pressure: 1.25,
    cross_asset_alpha: 1.25,
  },
  RANGING: {
    ema_trend: 0.56,
    mtf_alignment: 0.72,
    ichimoku_cloud: 0.66,
    macd_momentum: 0.7,
    rsi_stoch: 1.2,
    divergence: 1.22,
    volatility_bands: 1.16,
    volume_flow: 0.92,
    market_structure: 1.2,
    liquidity_sweep: 1.32,
    fib_confluence: 0.96,
    candle_patterns: 0.92,
    hurst_entropy: 1.25,
    orderbook_flow: 1.12,
    derivatives_pressure: 1.15,
    cross_asset_alpha: 0.94,
  },
  HIGH_VOLATILITY: {
    ema_trend: 0.8,
    mtf_alignment: 1.25,
    ichimoku_cloud: 0.92,
    macd_momentum: 0.75,
    rsi_stoch: 0.66,
    divergence: 0.95,
    volatility_bands: 1.02,
    volume_flow: 1.18,
    market_structure: 1.14,
    liquidity_sweep: 1.22,
    fib_confluence: 0.82,
    candle_patterns: 0.66,
    hurst_entropy: 1.18,
    orderbook_flow: 1.08,
    derivatives_pressure: 1.32,
    cross_asset_alpha: 1.05,
  },
};

function emptyBucket(): BucketStats {
  return { wins: 0, losses: 0, totalR: 0, totalPnlUsdt: 0 };
}

function cloneWeights(): Record<MarketRegime, Record<FactorId, number>> {
  const out = {} as Record<MarketRegime, Record<FactorId, number>>;
  for (const r of ALL_REGIMES) {
    out[r] = { ...BASE_WEIGHTS[r] };
  }
  return out;
}

function createEmptyFactorStats(): Record<FactorId, FactorStats> {
  const out = {} as Record<FactorId, FactorStats>;
  for (const f of ALL_FACTORS) {
    out[f] = { wins: 0, losses: 0, totalAttribution: 0, lastDelta: 0 };
  }
  return out;
}

function createEmptyRegimeStats(): Record<MarketRegime, BucketStats> {
  const out = {} as Record<MarketRegime, BucketStats>;
  for (const r of ALL_REGIMES) out[r] = emptyBucket();
  return out;
}

function createEmptyGradeStats(): Record<SignalGrade, BucketStats> {
  return { 'A+': emptyBucket(), A: emptyBucket(), B: emptyBucket(), C: emptyBucket() };
}

function createEmptyArchetypeStats(): Record<CoinArchetype, BucketStats> {
  return { MAJOR: emptyBucket(), LARGE_ALT: emptyBucket(), MID_ALT: emptyBucket(), MEME_MICRO: emptyBucket() };
}

function createEmptyShadowStats(): ShadowStats {
  return {
    evaluated: 0,
    wouldWin: 0,
    wouldLoss: 0,
    missedR: 0,
    avoidedLossR: 0,
    byGrade: createEmptyGradeStats(),
  };
}

export function createInitialBrain(): AIBrainState {
  return {
    version: 3,
    generation: 1,
    totalLearned: 0,
    wins: 0,
    losses: 0,
    breakevens: 0,
    grossProfitUsdt: 0,
    grossLossUsdt: 0,
    totalR: 0,
    currentStreak: 0,
    bestStreak: 0,
    worstStreak: 0,
    weights: cloneWeights(),
    factorStats: createEmptyFactorStats(),
    regimeStats: createEmptyRegimeStats(),
    symbolStats: {},
    gradeStats: createEmptyGradeStats(),
    archetypeStats: createEmptyArchetypeStats(),
    sessionStats: {},
    shadowStats: createEmptyShadowStats(),
    shadowSetups: [],
    calibratorSlope: 2.45,
    calibratorBias: -0.18,
    recentBrier: [],
    recentOutcomes: [],
    slAtrMultiplier: 1.7,
    adaptiveConfidenceBoost: 0,
    quickStopCount: 0,
    lessons: [],
    lastUpdatedAt: Date.now(),
  };
}

/**
 * Safely migrates a persisted v1 (9-factor) or v2 (12-factor) brain into v3 (16-factor Fort APEX)
 * without losing learned weights, lessons, or stats.
 */
export function migrateBrain(raw: Partial<AIBrainState> | null | undefined): AIBrainState {
  const fresh = createInitialBrain();
  if (!raw || typeof raw !== 'object') return fresh;

  const weights = cloneWeights();
  if (raw.weights && typeof raw.weights === 'object') {
    for (const r of ALL_REGIMES) {
      const savedReg = raw.weights[r];
      if (!savedReg) continue;
      for (const f of ALL_FACTORS) {
        const val = savedReg[f];
        if (typeof val === 'number' && Number.isFinite(val)) {
          weights[r][f] = clamp(val, 0.25, 2.4);
        }
      }
      // Keep average normalized around 1.0
      const mean = ALL_FACTORS.reduce((acc, f) => acc + weights[r][f], 0) / ALL_FACTORS.length;
      for (const f of ALL_FACTORS) {
        weights[r][f] = Number(clamp(weights[r][f] / (mean || 1), 0.28, 2.35).toFixed(3));
      }
    }
  }

  const factorStats = createEmptyFactorStats();
  if (raw.factorStats && typeof raw.factorStats === 'object') {
    for (const f of ALL_FACTORS) {
      if (raw.factorStats[f]) {
        factorStats[f] = {
          wins: Number(raw.factorStats[f].wins) || 0,
          losses: Number(raw.factorStats[f].losses) || 0,
          totalAttribution: Number(raw.factorStats[f].totalAttribution) || 0,
          lastDelta: Number(raw.factorStats[f].lastDelta) || 0,
        };
      }
    }
  }

  const regimeStats = createEmptyRegimeStats();
  if (raw.regimeStats && typeof raw.regimeStats === 'object') {
    for (const r of ALL_REGIMES) {
      if (raw.regimeStats[r]) {
        regimeStats[r] = { ...emptyBucket(), ...raw.regimeStats[r] };
      }
    }
  }

  const gradeStats = createEmptyGradeStats();
  if (raw.gradeStats && typeof raw.gradeStats === 'object') {
    for (const g of ALL_GRADES) {
      if (raw.gradeStats[g]) gradeStats[g] = { ...emptyBucket(), ...raw.gradeStats[g] };
    }
  }

  const archetypeStats = createEmptyArchetypeStats();
  if (raw.archetypeStats && typeof raw.archetypeStats === 'object') {
    for (const a of ALL_ARCHETYPES) {
      if (raw.archetypeStats[a]) archetypeStats[a] = { ...emptyBucket(), ...raw.archetypeStats[a] };
    }
  }

  const shadowStats = createEmptyShadowStats();
  if (raw.shadowStats && typeof raw.shadowStats === 'object') {
    shadowStats.evaluated = Number(raw.shadowStats.evaluated) || 0;
    shadowStats.wouldWin = Number(raw.shadowStats.wouldWin) || 0;
    shadowStats.wouldLoss = Number(raw.shadowStats.wouldLoss) || 0;
    shadowStats.missedR = Number(raw.shadowStats.missedR) || 0;
    shadowStats.avoidedLossR = Number(raw.shadowStats.avoidedLossR) || 0;
    if (raw.shadowStats.byGrade) {
      for (const g of ALL_GRADES) {
        if (raw.shadowStats.byGrade[g]) {
          shadowStats.byGrade[g] = { ...emptyBucket(), ...raw.shadowStats.byGrade[g] };
        }
      }
    }
  }

  return {
    ...fresh,
    ...raw,
    version: 3,
    weights,
    factorStats,
    regimeStats,
    symbolStats: raw.symbolStats && typeof raw.symbolStats === 'object' ? { ...raw.symbolStats } : {},
    gradeStats,
    archetypeStats,
    sessionStats: raw.sessionStats && typeof raw.sessionStats === 'object' ? { ...raw.sessionStats } : {},
    shadowStats,
    shadowSetups: Array.isArray(raw.shadowSetups) ? raw.shadowSetups.slice(0, 40) : [],
    recentBrier: Array.isArray(raw.recentBrier) ? raw.recentBrier.slice(-50) : [],
    recentOutcomes: Array.isArray(raw.recentOutcomes) ? raw.recentOutcomes.slice(-25) : [],
    lessons: Array.isArray(raw.lessons) ? raw.lessons.slice(0, 100) : [],
  };
}

export function calibrateConfidence(
  absRawScore: number,
  consensusPct: number,
  brain: AIBrainState
): number {
  const consensusFactor = clamp(consensusPct / 100, 0.25, 1);
  const logit = brain.calibratorSlope * absRawScore * (0.62 + 0.38 * consensusFactor) + brain.calibratorBias;
  const prob = sigmoid(logit);
  return Math.round(clamp(prob * 100, 12, 93));
}

/**
 * Computes an adaptive confidence adjustment based on the AI's real learned performance
 * in a specific (regime, symbol). Penalizes losing regimes/pairs once sample size is meaningful.
 */
export function getAdaptiveContextPenalty(
  brain: AIBrainState,
  regime: MarketRegime,
  symbol: string
): { delta: number; noteFa?: string } {
  let delta = 0;
  let noteFa: string | undefined;

  const reg = brain.regimeStats?.[regime];
  if (reg) {
    const n = reg.wins + reg.losses;
    if (n >= 8) {
      const wr = reg.wins / n;
      const expR = reg.totalR / n;
      if (wr < 0.36 && expR < -0.15) {
        delta -= 6;
        noteFa = `سابقه AI در ${REGIME_LABEL_FA[regime]} ضعیف بوده (${Math.round(wr * 100)}% برد)؛ سخت‌گیری افزایش یافت.`;
      } else if (wr >= 0.6 && expR > 0.25) {
        delta += 3;
      }
    }
  }

  const sym = brain.symbolStats?.[symbol];
  if (sym) {
    const n = sym.wins + sym.losses;
    if (n >= 6) {
      const wr = sym.wins / n;
      const expR = sym.totalR / n;
      if (wr < 0.34 && expR < -0.2) {
        delta -= 5;
        noteFa = noteFa ?? `عملکرد تاریخی AI روی ${symbol} ضعیف بوده (${Math.round(wr * 100)}% برد).`;
      } else if (wr >= 0.62 && expR > 0.3) {
        delta += 3;
      }
    }
  }

  return { delta: clamp(delta, -10, 5), noteFa };
}

export function computeAverageBrier(recentBrier: number[]): number {
  if (recentBrier.length === 0) return 0.24;
  return recentBrier.reduce((acc, v) => acc + v, 0) / recentBrier.length;
}

export function learnFromClosedSignal(
  brain: AIBrainState,
  signal: TrackedSignal,
  options?: { learningRate?: number }
): { brain: AIBrainState; lesson: LearningLesson } {
  const safe = migrateBrain(brain);
  const next: AIBrainState = {
    ...safe,
    weights: {
      TRENDING_UP: { ...safe.weights.TRENDING_UP },
      TRENDING_DOWN: { ...safe.weights.TRENDING_DOWN },
      RANGING: { ...safe.weights.RANGING },
      HIGH_VOLATILITY: { ...safe.weights.HIGH_VOLATILITY },
    },
    factorStats: { ...safe.factorStats },
    regimeStats: {
      TRENDING_UP: { ...safe.regimeStats.TRENDING_UP },
      TRENDING_DOWN: { ...safe.regimeStats.TRENDING_DOWN },
      RANGING: { ...safe.regimeStats.RANGING },
      HIGH_VOLATILITY: { ...safe.regimeStats.HIGH_VOLATILITY },
    },
    symbolStats: { ...safe.symbolStats },
    gradeStats: {
      'A+': { ...safe.gradeStats['A+'] },
      A: { ...safe.gradeStats.A },
      B: { ...safe.gradeStats.B },
      C: { ...safe.gradeStats.C },
    },
    archetypeStats: {
      MAJOR: { ...safe.archetypeStats.MAJOR },
      LARGE_ALT: { ...safe.archetypeStats.LARGE_ALT },
      MID_ALT: { ...safe.archetypeStats.MID_ALT },
      MEME_MICRO: { ...safe.archetypeStats.MEME_MICRO },
    },
    sessionStats: { ...safe.sessionStats },
    recentBrier: [...safe.recentBrier],
    recentOutcomes: [...safe.recentOutcomes],
    lessons: [...safe.lessons],
  };

  for (const f of ALL_FACTORS) {
    next.factorStats[f] = { ...safe.factorStats[f] };
  }

  const outcome: 'WIN' | 'LOSS' | 'BREAKEVEN' =
    signal.rMultiple > 0.12 ? 'WIN' : signal.rMultiple < -0.12 ? 'LOSS' : 'BREAKEVEN';

  next.totalLearned += 1;
  next.generation += 1;
  next.totalR = Number((next.totalR + signal.rMultiple).toFixed(4));

  if (signal.totalPnlUsdt >= 0) next.grossProfitUsdt += signal.totalPnlUsdt;
  else next.grossLossUsdt += Math.abs(signal.totalPnlUsdt);

  const symBucket = { ...(next.symbolStats[signal.symbol] ?? emptyBucket()) };
  const regBucket = next.regimeStats[signal.regime];
  symBucket.totalR = Number((symBucket.totalR + signal.rMultiple).toFixed(3));
  symBucket.totalPnlUsdt = Number((symBucket.totalPnlUsdt + signal.totalPnlUsdt).toFixed(2));
  regBucket.totalR = Number((regBucket.totalR + signal.rMultiple).toFixed(3));
  regBucket.totalPnlUsdt = Number((regBucket.totalPnlUsdt + signal.totalPnlUsdt).toFixed(2));

  if (outcome === 'WIN') {
    next.wins += 1;
    symBucket.wins += 1;
    regBucket.wins += 1;
    next.currentStreak = next.currentStreak >= 0 ? next.currentStreak + 1 : 1;
    next.bestStreak = Math.max(next.bestStreak, next.currentStreak);
    next.recentOutcomes.push(1);
  } else if (outcome === 'LOSS') {
    next.losses += 1;
    symBucket.losses += 1;
    regBucket.losses += 1;
    next.currentStreak = next.currentStreak <= 0 ? next.currentStreak - 1 : -1;
    next.worstStreak = Math.min(next.worstStreak, next.currentStreak);
    next.recentOutcomes.push(0);
  } else {
    next.breakevens += 1;
  }
  next.symbolStats[signal.symbol] = symBucket;
  const bumpBucket = (b: BucketStats) => {
    b.totalR = Number((b.totalR + signal.rMultiple).toFixed(3));
    b.totalPnlUsdt = Number((b.totalPnlUsdt + signal.totalPnlUsdt).toFixed(2));
    if (outcome === 'WIN') b.wins += 1;
    else if (outcome === 'LOSS') b.losses += 1;
  };
  if (signal.grade) bumpBucket(next.gradeStats[signal.grade]);
  if (signal.archetype) bumpBucket(next.archetypeStats[signal.archetype]);
  if (signal.session) {
    const sb = { ...(next.sessionStats[signal.session] ?? emptyBucket()) };
    bumpBucket(sb);
    next.sessionStats[signal.session] = sb;
  }
  if (next.recentOutcomes.length > 25) next.recentOutcomes.shift();

  // Decaying online learning rate bounded for stability
  const baseLr = options?.learningRate ?? 0.12;
  const lr = clamp(baseLr / (1 + next.totalLearned * 0.006), 0.035, 0.15);
  const l2Pull = 0.012;
  const dirSign = signal.side === 'LONG' ? 1 : -1;
  const clampedR = clamp(signal.rMultiple, -2.0, 2.5);
  const regimeWeights = next.weights[signal.regime];
  const baseRegime = BASE_WEIGHTS[signal.regime];

  const attributions: Array<{ factor: FactorId; aligned: number; reward: number }> = [];
  const beforeWeights: Record<FactorId, number> = { ...regimeWeights };

  for (const f of ALL_FACTORS) {
    const fScore = signal.factorScores[f] ?? 0;
    const aligned = fScore * dirSign;
    const reward = aligned * clampedR;
    attributions.push({ factor: f, aligned, reward });

    if (Math.abs(fScore) >= 0.18 && outcome !== 'BREAKEVEN') {
      if (reward > 0) next.factorStats[f].wins += 1;
      else if (reward < 0) next.factorStats[f].losses += 1;
    }
    next.factorStats[f].totalAttribution += reward;

    const updated =
      regimeWeights[f] * Math.exp(lr * clamp(reward, -1.5, 1.5)) + l2Pull * (baseRegime[f] - regimeWeights[f]);
    regimeWeights[f] = clamp(updated, 0.25, 2.4);
  }

  // Re-normalize regime weights so average stays around 1.0
  const meanW = ALL_FACTORS.reduce((acc, f) => acc + regimeWeights[f], 0) / ALL_FACTORS.length;
  const weightChanges: Array<{ factor: FactorId; before: number; after: number }> = [];
  for (const f of ALL_FACTORS) {
    regimeWeights[f] = Number(clamp(regimeWeights[f] / (meanW || 1), 0.25, 2.4).toFixed(3));
    const delta = Number((regimeWeights[f] - beforeWeights[f]).toFixed(3));
    next.factorStats[f].lastDelta = delta;
    if (Math.abs(delta) >= 0.008) {
      weightChanges.push({ factor: f, before: Number(beforeWeights[f].toFixed(2)), after: regimeWeights[f] });
    }
  }
  weightChanges.sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before));

  // Online logistic probability calibration (Platt-like SGD)
  if (outcome !== 'BREAKEVEN') {
    const y = outcome === 'WIN' ? 1 : 0;
    const x = Math.abs(signal.rawScore);
    const pred = sigmoid(next.calibratorSlope * x + next.calibratorBias);
    const err = y - pred;
    const calLr = 0.06;
    next.calibratorSlope = clamp(
      next.calibratorSlope + calLr * (err * x - 0.02 * (next.calibratorSlope - 2.45)),
      0.8,
      4.5
    );
    next.calibratorBias = clamp(
      next.calibratorBias + calLr * (err - 0.02 * (next.calibratorBias + 0.18)),
      -1.2,
      0.8
    );
    const brier = (pred - y) * (pred - y);
    next.recentBrier.push(Number(brier.toFixed(4)));
    if (next.recentBrier.length > 50) next.recentBrier.shift();
  }

  // Adaptive SL & confidence throttling
  const adjustmentsFa: string[] = [];
  const durationMin =
    signal.closedAt && signal.activatedAt ? (signal.closedAt - signal.activatedAt) / 60000 : 60;

  if (outcome === 'LOSS' && (durationMin < 25 || signal.mfeR >= 0.65)) {
    next.quickStopCount += 1;
    if (next.quickStopCount % 2 === 1 && next.slAtrMultiplier < 2.35) {
      const oldSl = next.slAtrMultiplier;
      next.slAtrMultiplier = Number(clamp(oldSl + 0.06, 1.3, 2.35).toFixed(2));
      adjustmentsFa.push(
        `حد ضرر کمی تنگ بود (ضریب ATR از ${oldSl.toFixed(2)} به ${next.slAtrMultiplier.toFixed(2)} افزایش یافت)`
      );
    }
  } else if (outcome === 'WIN' && signal.maeR < 0.35 && next.slAtrMultiplier > 1.5) {
    const oldSl = next.slAtrMultiplier;
    next.slAtrMultiplier = Number(clamp(oldSl - 0.02, 1.3, 2.35).toFixed(2));
    if (next.slAtrMultiplier !== oldSl) {
      adjustmentsFa.push(
        `دقت ورود بالا بود (ضریب ATR بهینه شد: ${oldSl.toFixed(2)} → ${next.slAtrMultiplier.toFixed(2)})`
      );
    }
  }

  if (next.recentOutcomes.length >= 6) {
    const window = next.recentOutcomes.slice(-12);
    const recentWinRate = window.reduce((a, b) => a + b, 0) / window.length;
    const prevBoost = next.adaptiveConfidenceBoost;
    if (recentWinRate < 0.4) {
      next.adaptiveConfidenceBoost = clamp(prevBoost + 2, 0, 12);
    } else if (recentWinRate < 0.48 && outcome === 'LOSS') {
      next.adaptiveConfidenceBoost = clamp(prevBoost + 1, 0, 12);
    } else if (recentWinRate >= 0.56) {
      next.adaptiveConfidenceBoost = clamp(prevBoost - 1, 0, 12);
    }
    if (next.adaptiveConfidenceBoost !== prevBoost) {
      adjustmentsFa.push(
        next.adaptiveConfidenceBoost > prevBoost
          ? `فیلتر سخت‌گیرانه‌تر شد: آستانه اطمینان +${next.adaptiveConfidenceBoost}%`
          : `روند بهبود یافت: آستانه اطمینان به +${next.adaptiveConfidenceBoost}% بازگشت`
      );
    }
  }

  attributions.sort((a, b) => b.reward - a.reward);
  const topCorrect = attributions[0]?.reward > 0.05 ? attributions[0].factor : undefined;
  const topWrong =
    attributions[attributions.length - 1]?.reward < -0.05
      ? attributions[attributions.length - 1].factor
      : undefined;

  for (const ch of weightChanges.slice(0, 3)) {
    const dirArrow = ch.after > ch.before ? '↑' : '↓';
    adjustmentsFa.push(
      `وزن «${FACTOR_META[ch.factor].shortFa}» در ${REGIME_LABEL_FA[signal.regime]}: ${ch.before.toFixed(2)} → ${ch.after.toFixed(2)} ${dirArrow}`
    );
  }

  const sideFa = signal.side === 'LONG' ? 'خرید (LONG)' : 'فروش (SHORT)';
  const regimeFa = REGIME_LABEL_FA[signal.regime];

  let headlineFa = '';
  let diagnosisFa = '';
  if (outcome === 'WIN') {
    headlineFa = `تأیید الگو در ${signal.symbol} (${sideFa}) · +${signal.rMultiple.toFixed(2)}R`;
    diagnosisFa = topCorrect
      ? `در رژیم ${regimeFa}، ماژول «${FACTOR_META[topCorrect].labelFa}» بیشترین سهم را در تشخیص درست داشت و وزن آن تقویت شد.`
      : `معامله با سود بسته شد و مدل کالیبراسیون اطمینان با نتیجه واقعی به‌روزرسانی گردید.`;
  } else if (outcome === 'LOSS') {
    headlineFa = `درس از خطا در ${signal.symbol} (${sideFa}) · ${signal.rMultiple.toFixed(2)}R`;
    const wrongPart = topWrong
      ? `ماژول «${FACTOR_META[topWrong].labelFa}» در رژیم ${regimeFa} سیگنال اشتباه/زودهنگام داد و وزن آن کاهش یافت.`
      : `در رژیم ${regimeFa}، حرکت قیمت خلاف اجماع اندیکاتورها بود.`;
    const correctPart = topCorrect
      ? ` ماژول «${FACTOR_META[topCorrect].labelFa}» هشدار مخالف داده بود و اعتبار بیشتری گرفت.`
      : '';
    diagnosisFa = `${wrongPart}${correctPart}`;
  } else {
    headlineFa = `خروج سر‌به‌سر در ${signal.symbol} (${sideFa})`;
    diagnosisFa = `معامله نزدیک نقطه ورود بسته شد؛ تنها تنظیمات جزئی وزن‌ها اعمال گردید.`;
  }

  const lesson: LearningLesson = {
    id: generateId('lsn'),
    signalId: signal.id,
    symbol: signal.symbol,
    timeframe: signal.timeframe,
    side: signal.side,
    regime: signal.regime,
    outcome,
    rMultiple: Number(signal.rMultiple.toFixed(2)),
    pnlUsdt: Number(signal.totalPnlUsdt.toFixed(2)),
    createdAt: Date.now(),
    headlineFa,
    diagnosisFa,
    adjustmentsFa: adjustmentsFa.length > 0 ? adjustmentsFa : ['تغییر وزن‌ها جزئی بود (نوسان در محدوده طبیعی)'],
    topCorrectFactor: topCorrect,
    topWrongFactor: topWrong,
    weightChanges,
    brierAfter: Number(computeAverageBrier(next.recentBrier).toFixed(3)),
  };

  next.lessons = [lesson, ...next.lessons].slice(0, 100);
  next.lastUpdatedAt = Date.now();

  return { brain: next, lesson };
}

export function getBrainSummary(brain: AIBrainState) {
  const decided = brain.wins + brain.losses;
  const winRatePct = decided > 0 ? (brain.wins / decided) * 100 : 0;
  const profitFactor =
    brain.grossLossUsdt > 0
      ? brain.grossProfitUsdt / brain.grossLossUsdt
      : brain.grossProfitUsdt > 0
        ? 9.99
        : 0;
  const expectancyR = brain.totalLearned > 0 ? brain.totalR / brain.totalLearned : 0;
  const avgBrier = computeAverageBrier(brain.recentBrier);
  const netPnlUsdt = brain.grossProfitUsdt - brain.grossLossUsdt;
  return {
    decided,
    winRatePct,
    profitFactor,
    expectancyR,
    avgBrier,
    netPnlUsdt,
  };
}

/**
 * Registers a skipped / low-score candidate setup into the counterfactual shadow tracker
 * so Fort AI can verify whether its filter saved a loss or missed a profit (eliminating selection bias).
 */
export function enqueueShadowSetup(brain: AIBrainState, analysis: AnalysisResult, nowMs = Date.now()): AIBrainState {
  const safe = migrateBrain(brain);
  if (Math.abs(analysis.rawScore) < 0.14) return safe;
  const side = analysis.candidateSide;
  const dup = safe.shadowSetups.some(
    (s) => s.symbol === analysis.symbol && (s.entryBarTime === analysis.barTime || s.side === side)
  );
  if (dup) return safe;

  const riskDist = Math.abs(analysis.entry - analysis.stopLoss);
  if (riskDist <= 1e-12) return safe;
  const target = analysis.takeProfits[1] ?? analysis.takeProfits[0];
  const targetR = Number(clamp(Math.abs(target - analysis.entry) / riskDist, 0.8, 4.0).toFixed(2));
  const factorScores: Partial<Record<FactorId, number>> = {};
  for (const f of analysis.factors) factorScores[f.id] = f.score;

  const item: ShadowSetup = {
    id: generateId('shd'),
    symbol: analysis.symbol,
    timeframe: analysis.timeframe,
    side,
    grade: analysis.grade,
    confidence: analysis.confidence,
    rawScore: analysis.rawScore,
    regime: analysis.regime,
    archetype: analysis.apex?.archetype ?? 'MID_ALT',
    session: (analysis.apex?.session ?? 'LONDON') as TradingSessionId,
    entryBarTime: analysis.barTime,
    createdAt: nowMs,
    entry: analysis.entry,
    stopLoss: analysis.stopLoss,
    target,
    targetR,
    factorScores,
  };
  return {
    ...safe,
    shadowSetups: [item, ...safe.shadowSetups].slice(0, 40),
  };
}

/**
 * Evaluates active shadow setups against latest candle high/low/close.
 * Applies a gentle 0.30x counterfactual weight + calibrator update when a skipped setup resolves,
 * WITHOUT altering the bot's real wins/losses/totalR/equity counters.
 */
export function evaluateShadowSetups(
  brain: AIBrainState,
  barsBySymbol: Record<string, { high: number; low: number; close: number }>,
  nowMs = Date.now()
): { brain: AIBrainState; resolvedCount: number; missedWins: number; avoidedLosses: number } {
  const safe = migrateBrain(brain);
  if (safe.shadowSetups.length === 0) {
    return { brain: safe, resolvedCount: 0, missedWins: 0, avoidedLosses: 0 };
  }

  let changed = false;
  let resolvedCount = 0;
  let missedWins = 0;
  let avoidedLosses = 0;
  const maxAgeMs = 18 * 3600 * 1000;

  const next: AIBrainState = {
    ...safe,
    weights: {
      TRENDING_UP: { ...safe.weights.TRENDING_UP },
      TRENDING_DOWN: { ...safe.weights.TRENDING_DOWN },
      RANGING: { ...safe.weights.RANGING },
      HIGH_VOLATILITY: { ...safe.weights.HIGH_VOLATILITY },
    },
    shadowStats: {
      ...safe.shadowStats,
      byGrade: {
        'A+': { ...safe.shadowStats.byGrade['A+'] },
        A: { ...safe.shadowStats.byGrade.A },
        B: { ...safe.shadowStats.byGrade.B },
        C: { ...safe.shadowStats.byGrade.C },
      },
    },
    shadowSetups: [],
  };

  for (const s of safe.shadowSetups) {
    const bar = barsBySymbol[s.symbol];
    if (!bar) {
      if (nowMs - s.createdAt < maxAgeMs) next.shadowSetups.push(s);
      else changed = true;
      continue;
    }

    const isLong = s.side === 'LONG';
    const hitSl = isLong ? bar.low <= s.stopLoss : bar.high >= s.stopLoss;
    const hitTp = isLong ? bar.high >= s.target : bar.low <= s.target;
    const expired = nowMs - s.createdAt >= maxAgeMs;

    if (!hitSl && !hitTp && !expired) {
      next.shadowSetups.push(s);
      continue;
    }
    changed = true;
    if (expired && !hitSl && !hitTp) continue;

    // Conservative: if both hit in same candle, count as SL
    const won = hitTp && !hitSl;
    const r = won ? s.targetR : -1;
    resolvedCount += 1;
    next.shadowStats.evaluated += 1;
    const gb = next.shadowStats.byGrade[s.grade];
    if (won) {
      missedWins += 1;
      next.shadowStats.wouldWin += 1;
      next.shadowStats.missedR = Number((next.shadowStats.missedR + r).toFixed(2));
      gb.wins += 1;
      gb.totalR = Number((gb.totalR + r).toFixed(2));
    } else {
      avoidedLosses += 1;
      next.shadowStats.wouldLoss += 1;
      next.shadowStats.avoidedLossR = Number((next.shadowStats.avoidedLossR + 1).toFixed(2));
      gb.losses += 1;
      gb.totalR = Number((gb.totalR - 1).toFixed(2));
    }

    // Gentle counterfactual weight update (0.30x normal LR) so the AI learns from low-score wins too
    const shadowLr = 0.025;
    const dirSign = isLong ? 1 : -1;
    const rw = next.weights[s.regime];
    const br = BASE_WEIGHTS[s.regime];
    for (const f of ALL_FACTORS) {
      const fScore = s.factorScores[f] ?? 0;
      const reward = clamp(fScore * dirSign * r, -1.2, 1.5);
      rw[f] = clamp(rw[f] * Math.exp(shadowLr * reward) + 0.004 * (br[f] - rw[f]), 0.25, 2.4);
    }
    const meanW = ALL_FACTORS.reduce((acc, f) => acc + rw[f], 0) / ALL_FACTORS.length;
    for (const f of ALL_FACTORS) {
      rw[f] = Number(clamp(rw[f] / (meanW || 1), 0.25, 2.4).toFixed(3));
    }

    // Gentle Platt calibrator nudge
    const y = won ? 1 : 0;
    const x = Math.abs(s.rawScore);
    const pred = sigmoid(next.calibratorSlope * x + next.calibratorBias);
    const err = y - pred;
    next.calibratorSlope = clamp(next.calibratorSlope + 0.04 * err * x, 0.8, 5.0);
    next.calibratorBias = clamp(next.calibratorBias + 0.03 * err, -1.2, 0.8);
  }

  return { brain: changed ? next : safe, resolvedCount, missedWins, avoidedLosses };
}

/**
 * Fractional-Kelly-inspired dynamic risk multiplier bounded in [0.4, 1.45].
 * Scales down in high volatility, weekends, meme coins, or low-score exploration tests;
 * scales modestly up on A+ high-predictability setups when the brain has proven positive edge.
 */
export function computeDynamicRiskMultiplier(
  analysis: AnalysisResult,
  brain: AIBrainState,
  isLowScoreTest = false
): number {
  if (isLowScoreTest) return 0.5;
  let mult = 1.0;
  if (analysis.grade === 'A+') mult *= 1.2;
  else if (analysis.grade === 'B') mult *= 0.85;
  else if (analysis.grade === 'C') mult *= 0.55;

  if (analysis.regime === 'HIGH_VOLATILITY') mult *= 0.7;
  if (analysis.apex?.isWeekend) mult *= 0.78;
  if (analysis.apex?.archetype === 'MEME_MICRO') mult *= 0.75;
  if ((analysis.apex?.volRatio ?? 1) >= 1.8) mult *= 0.8;
  if ((analysis.apex?.predictabilityPct ?? 50) >= 65) mult *= 1.1;

  const decided = brain.wins + brain.losses;
  if (decided >= 12) {
    const expR = brain.totalR / decided;
    if (expR > 0.25 && brain.currentStreak >= 2) mult *= 1.15;
    else if (expR < -0.15 || brain.currentStreak <= -3) mult *= 0.72;
  }
  return Number(clamp(mult, 0.4, 1.45).toFixed(2));
}
