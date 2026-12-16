import {
  FACTOR_META,
  REGIME_LABEL_FA,
  type AIBrainState,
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
  'macd_momentum',
  'rsi_stoch',
  'divergence',
  'volatility_bands',
  'volume_flow',
  'market_structure',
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
    ema_trend: 1.35,
    mtf_alignment: 1.4,
    macd_momentum: 1.15,
    rsi_stoch: 0.75,
    divergence: 0.85,
    volatility_bands: 1.0,
    volume_flow: 1.05,
    market_structure: 1.05,
    candle_patterns: 0.75,
  },
  TRENDING_DOWN: {
    ema_trend: 1.35,
    mtf_alignment: 1.4,
    macd_momentum: 1.15,
    rsi_stoch: 0.75,
    divergence: 0.85,
    volatility_bands: 1.0,
    volume_flow: 1.05,
    market_structure: 1.05,
    candle_patterns: 0.75,
  },
  RANGING: {
    ema_trend: 0.65,
    mtf_alignment: 0.8,
    macd_momentum: 0.8,
    rsi_stoch: 1.3,
    divergence: 1.25,
    volatility_bands: 1.25,
    volume_flow: 0.95,
    market_structure: 1.25,
    candle_patterns: 1.05,
  },
  HIGH_VOLATILITY: {
    ema_trend: 0.9,
    mtf_alignment: 1.3,
    macd_momentum: 0.9,
    rsi_stoch: 0.8,
    divergence: 0.95,
    volatility_bands: 1.1,
    volume_flow: 1.25,
    market_structure: 1.2,
    candle_patterns: 0.85,
  },
};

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

export function createInitialBrain(): AIBrainState {
  return {
    version: 1,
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
    calibratorSlope: 2.35,
    calibratorBias: -0.15,
    recentBrier: [],
    recentOutcomes: [],
    slAtrMultiplier: 1.65,
    adaptiveConfidenceBoost: 0,
    quickStopCount: 0,
    lessons: [],
    lastUpdatedAt: Date.now(),
  };
}

export function calibrateConfidence(
  absRawScore: number,
  consensusPct: number,
  brain: AIBrainState
): number {
  const consensusFactor = clamp(consensusPct / 100, 0.25, 1);
  const logit = brain.calibratorSlope * absRawScore * (0.65 + 0.35 * consensusFactor) + brain.calibratorBias;
  const prob = sigmoid(logit);
  return Math.round(clamp(prob * 100, 12, 92));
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
  const next: AIBrainState = {
    ...brain,
    weights: {
      TRENDING_UP: { ...brain.weights.TRENDING_UP },
      TRENDING_DOWN: { ...brain.weights.TRENDING_DOWN },
      RANGING: { ...brain.weights.RANGING },
      HIGH_VOLATILITY: { ...brain.weights.HIGH_VOLATILITY },
    },
    factorStats: { ...brain.factorStats },
    recentBrier: [...brain.recentBrier],
    recentOutcomes: [...brain.recentOutcomes],
    lessons: [...brain.lessons],
  };

  for (const f of ALL_FACTORS) {
    next.factorStats[f] = { ...brain.factorStats[f] };
  }

  const outcome: 'WIN' | 'LOSS' | 'BREAKEVEN' =
    signal.rMultiple > 0.12 ? 'WIN' : signal.rMultiple < -0.12 ? 'LOSS' : 'BREAKEVEN';

  next.totalLearned += 1;
  next.generation += 1;
  next.totalR += signal.rMultiple;

  if (signal.totalPnlUsdt >= 0) next.grossProfitUsdt += signal.totalPnlUsdt;
  else next.grossLossUsdt += Math.abs(signal.totalPnlUsdt);

  if (outcome === 'WIN') {
    next.wins += 1;
    next.currentStreak = next.currentStreak >= 0 ? next.currentStreak + 1 : 1;
    next.bestStreak = Math.max(next.bestStreak, next.currentStreak);
    next.recentOutcomes.push(1);
  } else if (outcome === 'LOSS') {
    next.losses += 1;
    next.currentStreak = next.currentStreak <= 0 ? next.currentStreak - 1 : -1;
    next.worstStreak = Math.min(next.worstStreak, next.currentStreak);
    next.recentOutcomes.push(0);
  } else {
    next.breakevens += 1;
  }
  if (next.recentOutcomes.length > 20) next.recentOutcomes.shift();

  // Decaying online learning rate bounded for stability
  const baseLr = options?.learningRate ?? 0.11;
  const lr = clamp(baseLr / (1 + next.totalLearned * 0.008), 0.035, 0.14);
  const l2Pull = 0.015;
  const dirSign = signal.side === 'LONG' ? 1 : -1;
  const clampedR = clamp(signal.rMultiple, -2.0, 2.5);
  const regimeWeights = next.weights[signal.regime];
  const baseRegime = BASE_WEIGHTS[signal.regime];

  const attributions: Array<{ factor: FactorId; aligned: number; reward: number }> = [];
  const beforeWeights: Record<FactorId, number> = { ...regimeWeights };

  for (const f of ALL_FACTORS) {
    const fScore = signal.factorScores[f] ?? 0;
    const aligned = fScore * dirSign; // +1 means factor strongly supported the opened side
    const reward = aligned * clampedR; // >0 means factor was right, <0 means factor was wrong
    attributions.push({ factor: f, aligned, reward });

    if (Math.abs(fScore) >= 0.18 && outcome !== 'BREAKEVEN') {
      if (reward > 0) next.factorStats[f].wins += 1;
      else if (reward < 0) next.factorStats[f].losses += 1;
    }
    next.factorStats[f].totalAttribution += reward;

    const updated =
      regimeWeights[f] * Math.exp(lr * clamp(reward, -1.5, 1.5)) + l2Pull * (baseRegime[f] - regimeWeights[f]);
    regimeWeights[f] = clamp(updated, 0.28, 2.35);
  }

  // Re-normalize regime weights so average stays around 1.0
  const meanW = ALL_FACTORS.reduce((acc, f) => acc + regimeWeights[f], 0) / ALL_FACTORS.length;
  const weightChanges: Array<{ factor: FactorId; before: number; after: number }> = [];
  for (const f of ALL_FACTORS) {
    regimeWeights[f] = Number(clamp(regimeWeights[f] / (meanW || 1), 0.28, 2.35).toFixed(3));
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
      next.calibratorSlope + calLr * (err * x - 0.02 * (next.calibratorSlope - 2.35)),
      0.8,
      4.5
    );
    next.calibratorBias = clamp(
      next.calibratorBias + calLr * (err - 0.02 * (next.calibratorBias + 0.15)),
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
    if (next.quickStopCount % 2 === 1 && next.slAtrMultiplier < 2.25) {
      const oldSl = next.slAtrMultiplier;
      next.slAtrMultiplier = Number(clamp(oldSl + 0.06, 1.25, 2.3).toFixed(2));
      adjustmentsFa.push(
        `حد ضرر کمی تنگ بود (ضریب ATR از ${oldSl.toFixed(2)} به ${next.slAtrMultiplier.toFixed(2)} افزایش یافت)`
      );
    }
  } else if (outcome === 'WIN' && signal.maeR < 0.35 && next.slAtrMultiplier > 1.45) {
    const oldSl = next.slAtrMultiplier;
    next.slAtrMultiplier = Number(clamp(oldSl - 0.02, 1.25, 2.3).toFixed(2));
    if (next.slAtrMultiplier !== oldSl) {
      adjustmentsFa.push(
        `دقت ورود بالا بود (ضریب ATR بهینه شد: ${oldSl.toFixed(2)} → ${next.slAtrMultiplier.toFixed(2)})`
      );
    }
  }

  if (next.recentOutcomes.length >= 6) {
    const window = next.recentOutcomes.slice(-10);
    const recentWinRate = window.reduce((a, b) => a + b, 0) / window.length;
    const prevBoost = next.adaptiveConfidenceBoost;
    if (recentWinRate < 0.4) {
      next.adaptiveConfidenceBoost = clamp(prevBoost + 2, 0, 10);
    } else if (recentWinRate < 0.48 && outcome === 'LOSS') {
      next.adaptiveConfidenceBoost = clamp(prevBoost + 1, 0, 10);
    } else if (recentWinRate >= 0.56) {
      next.adaptiveConfidenceBoost = clamp(prevBoost - 1, 0, 10);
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

  next.lessons = [lesson, ...next.lessons].slice(0, 80);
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
