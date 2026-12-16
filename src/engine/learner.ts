import {
  FACTOR_META,
  REGIME_LABEL_FA,
  type AIBrainState,
  type BucketStats,
  type FactorId,
  type FactorStats,
  type LearningLesson,
  type MarketRegime,
  type TrackedSignal,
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
];

export const ALL_REGIMES: MarketRegime[] = [
  'TRENDING_UP',
  'TRENDING_DOWN',
  'RANGING',
  'HIGH_VOLATILITY',
];

export const BASE_WEIGHTS: Record<MarketRegime, Record<FactorId, number>> = {
  TRENDING_UP: {
    ema_trend: 1.3,
    mtf_alignment: 1.45,
    ichimoku_cloud: 1.15,
    macd_momentum: 1.05,
    rsi_stoch: 0.72,
    divergence: 0.85,
    volatility_bands: 0.95,
    volume_flow: 1.05,
    market_structure: 1.08,
    liquidity_sweep: 0.9,
    fib_confluence: 0.85,
    candle_patterns: 0.65,
  },
  TRENDING_DOWN: {
    ema_trend: 1.3,
    mtf_alignment: 1.45,
    ichimoku_cloud: 1.15,
    macd_momentum: 1.05,
    rsi_stoch: 0.72,
    divergence: 0.85,
    volatility_bands: 0.95,
    volume_flow: 1.05,
    market_structure: 1.08,
    liquidity_sweep: 0.9,
    fib_confluence: 0.85,
    candle_patterns: 0.65,
  },
  RANGING: {
    ema_trend: 0.6,
    mtf_alignment: 0.75,
    ichimoku_cloud: 0.7,
    macd_momentum: 0.75,
    rsi_stoch: 1.25,
    divergence: 1.25,
    volatility_bands: 1.2,
    volume_flow: 0.95,
    market_structure: 1.25,
    liquidity_sweep: 1.35,
    fib_confluence: 1.0,
    candle_patterns: 0.95,
  },
  HIGH_VOLATILITY: {
    ema_trend: 0.85,
    mtf_alignment: 1.35,
    ichimoku_cloud: 1.0,
    macd_momentum: 0.8,
    rsi_stoch: 0.7,
    divergence: 1.0,
    volatility_bands: 1.05,
    volume_flow: 1.25,
    market_structure: 1.2,
    liquidity_sweep: 1.25,
    fib_confluence: 0.85,
    candle_patterns: 0.7,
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

export function createInitialBrain(): AIBrainState {
  return {
    version: 2,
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
 * Safely migrates a persisted v1 (9-factor) brain into v2 (12-factor) without losing learned weights or stats.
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

  return {
    ...fresh,
    ...raw,
    version: 2,
    weights,
    factorStats,
    regimeStats,
    symbolStats: raw.symbolStats && typeof raw.symbolStats === 'object' ? { ...raw.symbolStats } : {},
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
