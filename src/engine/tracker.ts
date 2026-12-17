import type {
  AnalysisResult,
  Candle,
  ChannelVerification,
  ExchangeId,
  ExecutionMode,
  FactorId,
  MarketRegime,
  ParsedChannelSignal,
  RiskConfig,
  SignalSource,
  Timeframe,
  TrackedSignal,
} from '../types/trading';
import { clamp, generateId, priceDecimals } from '../utils/format';

export function isSignalOpen(signal: TrackedSignal): boolean {
  return (
    signal.status === 'PENDING' ||
    signal.status === 'ACTIVE' ||
    signal.status === 'TP1_HIT' ||
    signal.status === 'TP2_HIT'
  );
}

export function getPartialWeights(tpCount: number): number[] {
  if (tpCount <= 1) return [1];
  if (tpCount === 2) return [0.5, 0.5];
  if (tpCount === 3) return [0.4, 0.35, 0.25];
  const each = 1 / tpCount;
  return new Array(tpCount).fill(each);
}

export function calculatePositionSize(params: {
  balanceUsdt: number;
  entry: number;
  stopLoss: number;
  risk: RiskConfig;
  leverageOverride?: number | null;
  riskMultiplier?: number;
}): { riskUsdt: number; quantity: number; notionalUsdt: number; marginUsdt: number; leverage: number } {
  const { balanceUsdt, entry, stopLoss, risk, leverageOverride, riskMultiplier = 1 } = params;
  const safeBalance = Math.max(balanceUsdt, 10);
  const leverage = clamp(leverageOverride ?? risk.leverage, 1, 20);
  const mult = clamp(riskMultiplier, 0.25, 1.6);
  const riskUsdt = safeBalance * (clamp(risk.riskPerTradePct, 0.25, 10) / 100) * mult;
  const slDist = Math.max(Math.abs(entry - stopLoss), entry * 0.002);
  let quantity = riskUsdt / slDist;
  let notionalUsdt = quantity * entry;

  // Never allocate more than 35% of balance as margin on a single trade
  const maxMargin = safeBalance * 0.35;
  const maxNotional = maxMargin * leverage;
  if (notionalUsdt > maxNotional) {
    notionalUsdt = maxNotional;
    quantity = notionalUsdt / entry;
  }

  const marginUsdt = notionalUsdt / leverage;
  const effectiveRisk = quantity * slDist;

  return {
    riskUsdt: Number(effectiveRisk.toFixed(2)),
    quantity,
    notionalUsdt: Number(notionalUsdt.toFixed(2)),
    marginUsdt: Number(marginUsdt.toFixed(2)),
    leverage,
  };
}

export function createSignalFromAnalysis(params: {
  analysis: AnalysisResult;
  sideOverride?: 'LONG' | 'SHORT';
  balanceUsdt: number;
  risk: RiskConfig;
  executionMode: ExecutionMode;
  exchangeOrderId?: string;
  exchangeUsed?: ExchangeId;
  riskMultiplier?: number;
  isLowScoreTest?: boolean;
  nowMs?: number;
}): TrackedSignal {
  const {
    analysis,
    sideOverride,
    balanceUsdt,
    risk,
    executionMode,
    exchangeOrderId,
    exchangeUsed,
    riskMultiplier = 1,
    isLowScoreTest = false,
  } = params;
  const now = params.nowMs ?? Date.now();
  const side: 'LONG' | 'SHORT' =
    sideOverride ?? (analysis.side === 'NEUTRAL' ? (analysis.rawScore >= 0 ? 'LONG' : 'SHORT') : analysis.side);

  const slip = risk.slippagePct / 100;
  const fillPrice = side === 'LONG' ? analysis.entry * (1 + slip) : analysis.entry * (1 - slip);

  const sizing = calculatePositionSize({
    balanceUsdt,
    entry: fillPrice,
    stopLoss: analysis.stopLoss,
    risk,
    riskMultiplier,
  });

  const entryFee = sizing.notionalUsdt * (risk.feeRatePct / 100);
  const factorScores: Partial<Record<FactorId, number>> = {};
  for (const f of analysis.factors) factorScores[f.id] = f.score;

  return {
    id: generateId('sig'),
    symbol: analysis.symbol,
    timeframe: analysis.timeframe,
    side,
    grade: analysis.grade,
    archetype: analysis.apex?.archetype,
    session: analysis.apex?.session,
    isLowScoreTest,
    source: 'ai',
    priceSource: analysis.source,
    status: 'ACTIVE',
    createdAt: now,
    activatedAt: now,
    entryBarTime: analysis.barTime,
    entry: analysis.entry,
    fillPrice,
    initialStopLoss: analysis.stopLoss,
    currentStopLoss: analysis.stopLoss,
    movedToBreakeven: false,
    takeProfits: [...analysis.takeProfits],
    hitTPIndices: [],
    currentPrice: analysis.price,
    highestPrice: analysis.price,
    lowestPrice: analysis.price,
    mfeR: 0,
    maeR: 0,
    leverage: sizing.leverage,
    marginUsdt: sizing.marginUsdt,
    notionalUsdt: sizing.notionalUsdt,
    quantity: sizing.quantity,
    riskUsdt: sizing.riskUsdt,
    remainingRatio: 1,
    realizedPnlUsdt: -entryFee,
    unrealizedPnlUsdt: 0,
    totalPnlUsdt: -entryFee,
    pnlPctOnMargin: sizing.marginUsdt > 0 ? (-entryFee / sizing.marginUsdt) * 100 : 0,
    rMultiple: sizing.riskUsdt > 0 ? -entryFee / sizing.riskUsdt : 0,
    feesPaidUsdt: entryFee,
    confidence: analysis.confidence,
    rawScore: analysis.rawScore,
    regime: analysis.regime,
    factorScores,
    executionMode,
    exchangeOrderId,
    exchangeUsed,
    learned: false,
    reasonsFa: [...analysis.reasonsFa],
  };
}

export function createSignalFromChannel(params: {
  parsed: ParsedChannelSignal;
  marketPrice: number;
  timeframe: Timeframe;
  analysis?: AnalysisResult | null;
  verification?: ChannelVerification;
  balanceUsdt: number;
  risk: RiskConfig;
  executionMode: ExecutionMode;
  exchangeOrderId?: string;
  exchangeUsed?: ExchangeId;
  source?: SignalSource;
}): TrackedSignal {
  const { parsed, marketPrice, timeframe, analysis, verification, balanceUsdt, risk, executionMode } = params;
  const now = Date.now();
  const entry = parsed.isMarket || parsed.entry === null ? marketPrice : parsed.entry;
  const defaultSlDist = marketPrice * 0.02;
  const fallbackSl =
    verification?.suggestedSL ??
    (parsed.side === 'LONG' ? entry - defaultSlDist : entry + defaultSlDist);
  let stopLoss = parsed.stopLoss ?? fallbackSl;
  const isSlInverted =
    (parsed.side === 'LONG' && stopLoss >= entry) ||
    (parsed.side === 'SHORT' && stopLoss <= entry);
  // In paper/demo mode, recover from inverted SL typo using AI's suggested SL so every channel signal can still be audited
  if (isSlInverted && executionMode === 'paper') {
    const fbValid =
      (parsed.side === 'LONG' && fallbackSl < entry) ||
      (parsed.side === 'SHORT' && fallbackSl > entry);
    stopLoss = fbValid ? fallbackSl : parsed.side === 'LONG' ? entry - defaultSlDist : entry + defaultSlDist;
  }

  const riskDist = Math.max(Math.abs(entry - stopLoss), marketPrice * 0.003);
  const dec = priceDecimals(marketPrice);
  const round = (v: number) => Number(v.toFixed(dec));
  const takeProfits =
    parsed.takeProfits.length > 0
      ? parsed.takeProfits.slice(0, 4)
      : [
          round(parsed.side === 'LONG' ? entry + riskDist * 1.3 : entry - riskDist * 1.3),
          round(parsed.side === 'LONG' ? entry + riskDist * 2.2 : entry - riskDist * 2.2),
        ];

  const isImmediate =
    parsed.isMarket ||
    Math.abs(entry - marketPrice) / marketPrice <= 0.0025 ||
    (parsed.entryRange !== null && marketPrice >= parsed.entryRange[0] && marketPrice <= parsed.entryRange[1]);

  const slip = isImmediate ? risk.slippagePct / 100 : 0;
  const fillPrice = isImmediate
    ? parsed.side === 'LONG'
      ? marketPrice * (1 + slip)
      : marketPrice * (1 - slip)
    : entry;

  const sizing = calculatePositionSize({
    balanceUsdt,
    entry: fillPrice,
    stopLoss,
    risk,
    leverageOverride: parsed.leverage,
  });

  const entryFee = isImmediate ? sizing.notionalUsdt * (risk.feeRatePct / 100) : 0;
  const factorScores: Partial<Record<FactorId, number>> = {};
  if (analysis) {
    for (const f of analysis.factors) factorScores[f.id] = f.score;
  }

  return {
    id: generateId('csig'),
    symbol: parsed.symbol,
    timeframe,
    side: parsed.side,
    source: params.source ?? parsed.source,
    channelName: parsed.channelName,
    status: isImmediate ? 'ACTIVE' : 'PENDING',
    createdAt: now,
    activatedAt: isImmediate ? now : undefined,
    entry,
    fillPrice,
    initialStopLoss: stopLoss,
    currentStopLoss: stopLoss,
    movedToBreakeven: false,
    takeProfits,
    hitTPIndices: [],
    currentPrice: marketPrice,
    highestPrice: marketPrice,
    lowestPrice: marketPrice,
    mfeR: 0,
    maeR: 0,
    leverage: sizing.leverage,
    marginUsdt: sizing.marginUsdt,
    notionalUsdt: sizing.notionalUsdt,
    quantity: sizing.quantity,
    riskUsdt: sizing.riskUsdt,
    remainingRatio: 1,
    realizedPnlUsdt: -entryFee,
    unrealizedPnlUsdt: 0,
    totalPnlUsdt: -entryFee,
    pnlPctOnMargin: sizing.marginUsdt > 0 ? (-entryFee / sizing.marginUsdt) * 100 : 0,
    rMultiple: sizing.riskUsdt > 0 ? -entryFee / sizing.riskUsdt : 0,
    feesPaidUsdt: entryFee,
    confidence: verification?.score ?? analysis?.confidence ?? 55,
    rawScore: analysis?.rawScore ?? (parsed.side === 'LONG' ? 0.2 : -0.2),
    regime: (analysis?.regime ?? 'RANGING') as MarketRegime,
    factorScores,
    executionMode,
    exchangeOrderId: params.exchangeOrderId,
    exchangeUsed: params.exchangeUsed,
    learned: false,
    reasonsFa: verification?.reasonsFa ?? [`سیگنال دریافتی از ${parsed.channelName}`],
    rawChannelText: parsed.rawText,
    channelVerification: verification,
  };
}

export interface StepResult {
  signal: TrackedSignal;
  justClosed: boolean;
  justHitTp: number | null;
  justActivated: boolean;
}

export function evaluateSignalStep(
  signal: TrackedSignal,
  bar: Pick<Candle, 'high' | 'low' | 'close'>,
  risk: RiskConfig,
  nowMs = Date.now()
): StepResult {
  if (!isSignalOpen(signal)) {
    return { signal, justClosed: false, justHitTp: null, justActivated: false };
  }

  const next: TrackedSignal = {
    ...signal,
    hitTPIndices: [...signal.hitTPIndices],
  };

  let justActivated = false;
  let justHitTp: number | null = null;
  let justClosed = false;

  const feeRate = risk.feeRatePct / 100;
  const slip = risk.slippagePct / 100;
  const dir = next.side === 'LONG' ? 1 : -1;
  const riskDist = Math.max(Math.abs(next.fillPrice - next.initialStopLoss), next.fillPrice * 0.002);

  // 1. Check activation for PENDING orders
  if (next.status === 'PENDING') {
    next.currentPrice = bar.close;
    const expiryMs = risk.signalExpiryHours * 3600 * 1000;
    if (nowMs - next.createdAt > expiryMs) {
      next.status = 'EXPIRED';
      next.closedAt = nowMs;
      next.closeReasonFa = 'سفارش در زمان مجاز فعال نشد (منقضی شد)';
      return { signal: next, justClosed: true, justHitTp: null, justActivated: false };
    }
    const touchedEntry = bar.low <= next.entry && bar.high >= next.entry;
    if (!touchedEntry) {
      return { signal: next, justClosed: false, justHitTp: null, justActivated: false };
    }
    next.status = 'ACTIVE';
    next.activatedAt = nowMs;
    next.fillPrice = next.entry;
    const entryFee = next.notionalUsdt * feeRate;
    next.feesPaidUsdt += entryFee;
    next.realizedPnlUsdt -= entryFee;
    justActivated = true;
  }

  // Update MFE/MAE
  next.highestPrice = Math.max(next.highestPrice, bar.high);
  next.lowestPrice = Math.min(next.lowestPrice, bar.low);
  const favDist = next.side === 'LONG' ? next.highestPrice - next.fillPrice : next.fillPrice - next.lowestPrice;
  const advDist = next.side === 'LONG' ? next.fillPrice - next.lowestPrice : next.highestPrice - next.fillPrice;
  next.mfeR = Math.max(next.mfeR, favDist / riskDist);
  next.maeR = Math.max(next.maeR, advDist / riskDist);

  // 2. Check Stop Loss first (conservative ordering when both hit in same candle)
  const slHit = next.side === 'LONG' ? bar.low <= next.currentStopLoss : bar.high >= next.currentStopLoss;
  if (slHit) {
    const exitPrice =
      next.side === 'LONG' ? next.currentStopLoss * (1 - slip) : next.currentStopLoss * (1 + slip);
    const qtyClosed = next.quantity * next.remainingRatio;
    const gross = (exitPrice - next.fillPrice) * dir * qtyClosed;
    const fee = qtyClosed * exitPrice * feeRate;
    next.realizedPnlUsdt += gross - fee;
    next.feesPaidUsdt += fee;
    next.remainingRatio = 0;
    next.unrealizedPnlUsdt = 0;
    next.totalPnlUsdt = next.realizedPnlUsdt;
    next.currentPrice = exitPrice;
    next.rMultiple = next.riskUsdt > 0 ? next.totalPnlUsdt / next.riskUsdt : 0;
    next.pnlPctOnMargin = next.marginUsdt > 0 ? (next.totalPnlUsdt / next.marginUsdt) * 100 : 0;
    next.closedAt = nowMs;
    next.status = next.totalPnlUsdt > next.riskUsdt * 0.12 ? 'WIN' : 'LOSS';
    next.closeReasonFa = next.movedToBreakeven
      ? 'خروج با حد ضرر ریسک‌فری (بعد از TP1)'
      : 'برخورد به حد ضرر (Stop Loss)';
    return { signal: next, justClosed: true, justHitTp: null, justActivated };
  }

  // 3. Check Take Profit levels sequentially
  const weights = getPartialWeights(next.takeProfits.length);
  for (let i = 0; i < next.takeProfits.length; i++) {
    if (next.hitTPIndices.includes(i)) continue;
    const tp = next.takeProfits[i];
    const hit = next.side === 'LONG' ? bar.high >= tp : bar.low <= tp;
    if (!hit) break;

    const isLast = i === next.takeProfits.length - 1;
    const ratioToClose = isLast ? next.remainingRatio : Math.min(weights[i], next.remainingRatio);
    const qtyClosed = next.quantity * ratioToClose;
    const gross = (tp - next.fillPrice) * dir * qtyClosed;
    const fee = qtyClosed * tp * feeRate;
    next.realizedPnlUsdt += gross - fee;
    next.feesPaidUsdt += fee;
    next.remainingRatio = Math.max(0, next.remainingRatio - ratioToClose);
    next.hitTPIndices.push(i);
    justHitTp = i + 1;

    if (i === 0 && risk.moveSlToBreakevenOnTp1 && !next.movedToBreakeven) {
      const beBuffer = next.fillPrice * (feeRate * 2.2);
      next.currentStopLoss = next.side === 'LONG' ? next.fillPrice + beBuffer : next.fillPrice - beBuffer;
      next.movedToBreakeven = true;
    }

    if (isLast || next.remainingRatio <= 0.001) {
      next.remainingRatio = 0;
      next.status = 'WIN';
      next.closedAt = nowMs;
      next.currentPrice = tp;
      next.closeReasonFa = `برخورد کامل به تمام تارگت‌ها (TP${i + 1})`;
      justClosed = true;
      break;
    } else if (i === 0) {
      next.status = 'TP1_HIT';
    } else if (i === 1) {
      next.status = 'TP2_HIT';
    }
  }

  // 4. Optional trailing stop after TP1
  if (!justClosed && risk.trailingAfterTp1 && next.hitTPIndices.includes(0)) {
    const trailDist = riskDist * 0.85;
    if (next.side === 'LONG') {
      const candidateSl = next.highestPrice - trailDist;
      if (candidateSl > next.currentStopLoss) {
        next.currentStopLoss = candidateSl;
        next.movedToBreakeven = true;
      }
    } else {
      const candidateSl = next.lowestPrice + trailDist;
      if (candidateSl < next.currentStopLoss) {
        next.currentStopLoss = candidateSl;
        next.movedToBreakeven = true;
      }
    }
  }

  // 5. Mark-to-market unrealized PnL
  if (!justClosed) {
    next.currentPrice = bar.close;
    const remQty = next.quantity * next.remainingRatio;
    const estExitFee = remQty * bar.close * feeRate;
    next.unrealizedPnlUsdt = (bar.close - next.fillPrice) * dir * remQty - estExitFee;
    next.totalPnlUsdt = next.realizedPnlUsdt + next.unrealizedPnlUsdt;
  } else {
    next.unrealizedPnlUsdt = 0;
    next.totalPnlUsdt = next.realizedPnlUsdt;
  }

  next.rMultiple = next.riskUsdt > 0 ? next.totalPnlUsdt / next.riskUsdt : 0;
  next.pnlPctOnMargin = next.marginUsdt > 0 ? (next.totalPnlUsdt / next.marginUsdt) * 100 : 0;

  // 6. Expiry if stuck active too long (4x signalExpiryHours)
  if (!justClosed && next.activatedAt && nowMs - next.activatedAt > risk.signalExpiryHours * 4 * 3600 * 1000) {
    return closeSignalManually(next, bar.close, risk, 'انقضای زمانی معامله (بسته شده با قیمت بازار)', nowMs);
  }

  return { signal: next, justClosed, justHitTp, justActivated };
}

export function closeSignalManually(
  signal: TrackedSignal,
  price: number,
  risk: RiskConfig,
  reasonFa = 'بسته‌شدن دستی توسط کاربر',
  nowMs = Date.now()
): StepResult {
  if (!isSignalOpen(signal)) {
    return { signal, justClosed: false, justHitTp: null, justActivated: false };
  }

  if (signal.status === 'PENDING') {
    return {
      signal: {
        ...signal,
        status: 'CANCELLED',
        closedAt: nowMs,
        closeReasonFa: reasonFa,
      },
      justClosed: true,
      justHitTp: null,
      justActivated: false,
    };
  }

  const dir = signal.side === 'LONG' ? 1 : -1;
  const slip = risk.slippagePct / 100;
  const exitPrice = signal.side === 'LONG' ? price * (1 - slip) : price * (1 + slip);
  const remQty = signal.quantity * signal.remainingRatio;
  const gross = (exitPrice - signal.fillPrice) * dir * remQty;
  const fee = remQty * exitPrice * (risk.feeRatePct / 100);
  const realized = signal.realizedPnlUsdt + gross - fee;
  const rMult = signal.riskUsdt > 0 ? realized / signal.riskUsdt : 0;

  return {
    signal: {
      ...signal,
      status: rMult >= -0.05 ? 'WIN' : 'LOSS',
      closedAt: nowMs,
      currentPrice: exitPrice,
      remainingRatio: 0,
      realizedPnlUsdt: realized,
      unrealizedPnlUsdt: 0,
      totalPnlUsdt: realized,
      feesPaidUsdt: signal.feesPaidUsdt + fee,
      rMultiple: rMult,
      pnlPctOnMargin: signal.marginUsdt > 0 ? (realized / signal.marginUsdt) * 100 : 0,
      closeReasonFa: reasonFa,
    },
    justClosed: true,
    justHitTp: null,
    justActivated: false,
  };
}
