export type Timeframe = '5m' | '15m' | '1h' | '4h';

export type SignalSide = 'LONG' | 'SHORT' | 'NEUTRAL';

export type MarketRegime = 'TRENDING_UP' | 'TRENDING_DOWN' | 'RANGING' | 'HIGH_VOLATILITY';

export type ExchangeId = 'toobit' | 'binance' | 'bybit';

export type MarketType = 'futures' | 'spot';

export type DataSourceMode = 'auto' | ExchangeId | 'simulated';

export type DataSourceOrigin = ExchangeId | 'simulated';

export type ExecutionMode = 'paper' | 'live';

export type SignalSource = 'ai' | 'telegram' | 'notification' | 'manual';

export type SignalStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'TP1_HIT'
  | 'TP2_HIT'
  | 'WIN'
  | 'LOSS'
  | 'EXPIRED'
  | 'CANCELLED';

export type FactorId =
  | 'ema_trend'
  | 'mtf_alignment'
  | 'macd_momentum'
  | 'rsi_stoch'
  | 'divergence'
  | 'volatility_bands'
  | 'volume_flow'
  | 'market_structure'
  | 'candle_patterns';

export interface Candle {
  /** Unix timestamp in seconds */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TickerInfo {
  symbol: string;
  price: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  source: DataSourceOrigin;
  updatedAt: number;
}

export interface FactorResult {
  id: FactorId;
  labelFa: string;
  /** Normalized directional score in [-1, +1] */
  score: number;
  /** Current learned weight used for this regime */
  weight: number;
  /** Weighted contribution = score * weight */
  contribution: number;
  /** Short Persian explanation of reading */
  summaryFa: string;
  /** Key numeric tag for quick inspection */
  metric: string;
}

export interface StructureZone {
  type: 'support' | 'resistance' | 'ob_bull' | 'ob_bear' | 'fvg_bull' | 'fvg_bear';
  price: number;
  strength: number;
}

export interface IndicatorSnapshot {
  ema20: number;
  ema50: number;
  ema200: number;
  rsi14: number;
  stochK: number;
  macd: number;
  macdSignal: number;
  macdHist: number;
  adx14: number;
  plusDI: number;
  minusDI: number;
  atr14: number;
  atrPct: number;
  bbUpper: number;
  bbMiddle: number;
  bbLower: number;
  bbWidthPct: number;
  bbPercentB: number;
  vwap: number;
  mfi14: number;
  cci20: number;
  supertrendDir: 1 | -1;
  supertrendValue: number;
  relativeVolume: number;
  obvSlope: number;
}

export interface AnalysisResult {
  symbol: string;
  timeframe: Timeframe;
  higherTimeframe: Timeframe;
  timestamp: number;
  source: DataSourceOrigin;
  price: number;
  side: SignalSide;
  /** Raw ensemble score before logistic calibration, roughly [-1, +1] */
  rawScore: number;
  /** Calibrated probability/confidence in [0, 100] */
  confidence: number;
  /** Agreement among non-neutral factors in [0, 100] */
  consensusPct: number;
  regime: MarketRegime;
  regimeLabelFa: string;
  regimeStrength: number;
  entry: number;
  entryZone: [number, number];
  stopLoss: number;
  takeProfits: [number, number, number];
  riskRewardTP1: number;
  riskRewardTP2: number;
  riskRewardTP3: number;
  slDistancePct: number;
  factors: FactorResult[];
  indicators: IndicatorSnapshot;
  structureLabelFa: string;
  zones: StructureZone[];
  patternsFa: string[];
  divergenceFa: string | null;
  reasonsFa: string[];
  warningsFa: string[];
  /** Chart overlay series matching the input candles length */
  overlays: {
    ema20: Array<number | null>;
    ema50: Array<number | null>;
    ema200: Array<number | null>;
    bbUpper: Array<number | null>;
    bbLower: Array<number | null>;
  };
}

export interface ChannelVerification {
  verdict: 'APPROVE' | 'CAUTION' | 'REJECT';
  verdictLabelFa: string;
  score: number;
  aiSide: SignalSide;
  aiConfidence: number;
  riskReward: number;
  reasonsFa: string[];
  warningsFa: string[];
  suggestedSL?: number;
}

export interface ParsedChannelSignal {
  rawText: string;
  symbol: string;
  side: 'LONG' | 'SHORT';
  entry: number | null;
  entryRange: [number, number] | null;
  isMarket: boolean;
  stopLoss: number | null;
  takeProfits: number[];
  leverage: number | null;
  confidence: number;
  channelName: string;
  source: Exclude<SignalSource, 'ai'>;
  receivedAt: number;
}

export interface TrackedSignal {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  side: 'LONG' | 'SHORT';
  source: SignalSource;
  channelName?: string;
  status: SignalStatus;
  createdAt: number;
  activatedAt?: number;
  closedAt?: number;
  entry: number;
  fillPrice: number;
  initialStopLoss: number;
  currentStopLoss: number;
  movedToBreakeven: boolean;
  takeProfits: number[];
  hitTPIndices: number[];
  currentPrice: number;
  highestPrice: number;
  lowestPrice: number;
  /** Max favorable excursion in R */
  mfeR: number;
  /** Max adverse excursion in R */
  maeR: number;
  leverage: number;
  marginUsdt: number;
  notionalUsdt: number;
  quantity: number;
  riskUsdt: number;
  remainingRatio: number;
  realizedPnlUsdt: number;
  unrealizedPnlUsdt: number;
  totalPnlUsdt: number;
  pnlPctOnMargin: number;
  rMultiple: number;
  feesPaidUsdt: number;
  confidence: number;
  rawScore: number;
  regime: MarketRegime;
  factorScores: Partial<Record<FactorId, number>>;
  executionMode: ExecutionMode;
  exchangeOrderId?: string;
  exchangeUsed?: ExchangeId;
  closeReasonFa?: string;
  lessonId?: string;
  learned: boolean;
  reasonsFa: string[];
  rawChannelText?: string;
  channelVerification?: ChannelVerification;
}

export interface FactorStats {
  wins: number;
  losses: number;
  totalAttribution: number;
  lastDelta: number;
}

export interface LearningLesson {
  id: string;
  signalId: string;
  symbol: string;
  timeframe: Timeframe;
  side: 'LONG' | 'SHORT';
  regime: MarketRegime;
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
  rMultiple: number;
  pnlUsdt: number;
  createdAt: number;
  headlineFa: string;
  diagnosisFa: string;
  adjustmentsFa: string[];
  topCorrectFactor?: FactorId;
  topWrongFactor?: FactorId;
  weightChanges: Array<{ factor: FactorId; before: number; after: number }>;
  brierAfter: number;
}

export interface ChannelStats {
  name: string;
  total: number;
  wins: number;
  losses: number;
  totalR: number;
  totalPnlUsdt: number;
  approvedCount: number;
  rejectedCount: number;
  lastSignalAt: number;
}

export interface AIBrainState {
  version: number;
  generation: number;
  totalLearned: number;
  wins: number;
  losses: number;
  breakevens: number;
  grossProfitUsdt: number;
  grossLossUsdt: number;
  totalR: number;
  currentStreak: number;
  bestStreak: number;
  worstStreak: number;
  /** Regime-specific weights for each of the 9 factors */
  weights: Record<MarketRegime, Record<FactorId, number>>;
  /** Global performance statistics per factor */
  factorStats: Record<FactorId, FactorStats>;
  /** Online logistic calibrator: P(win) = sigmoid(calibratorSlope * |rawScore| + calibratorBias) */
  calibratorSlope: number;
  calibratorBias: number;
  /** Rolling Brier score entries (0 = perfect, 0.25 = random 50/50) */
  recentBrier: number[];
  /** Recent outcomes (+1 win, 0 loss) for adaptive threshold throttling */
  recentOutcomes: number[];
  /** Adaptive ATR multiplier for SL distance */
  slAtrMultiplier: number;
  /** Adaptive confidence boost added to threshold after drawdown streaks */
  adaptiveConfidenceBoost: number;
  /** Count of rapid stop-outs suggesting tight SL */
  quickStopCount: number;
  lessons: LearningLesson[];
  lastUpdatedAt: number;
}

export interface ExchangeCredentials {
  apiKey: string;
  apiSecret: string;
  testnet: boolean;
}

export interface TelegramConfig {
  enabled: boolean;
  botToken: string;
  channelFilter: string;
  lastUpdateId: number;
}

export interface NotificationListenerConfig {
  enabled: boolean;
  allowedPackages: string[];
  channelKeywords: string[];
}

export interface RiskConfig {
  riskPerTradePct: number;
  maxOpenTrades: number;
  maxDailyLossPct: number;
  leverage: number;
  minConfidence: number;
  minRiskReward: number;
  moveSlToBreakevenOnTp1: boolean;
  trailingAfterTp1: boolean;
  autoExecuteAiSignals: boolean;
  autoExecuteChannelSignals: boolean;
  minChannelAiScore: number;
  feeRatePct: number;
  slippagePct: number;
  signalExpiryHours: number;
}

export interface AppSettings {
  executionMode: ExecutionMode;
  exchange: ExchangeId;
  marketType: MarketType;
  dataSourceMode: DataSourceMode;
  timeframe: Timeframe;
  watchlist: string[];
  scanIntervalSec: number;
  autoScanEnabled: boolean;
  keepAliveEnabled: boolean;
  keepScreenOn: boolean;
  alertsEnabled: boolean;
  paperInitialBalance: number;
  risk: RiskConfig;
  credentials: Record<ExchangeId, ExchangeCredentials>;
  telegram: TelegramConfig;
  notificationListener: NotificationListenerConfig;
}

export interface BacktestTrade {
  symbol: string;
  side: 'LONG' | 'SHORT';
  entryTime: number;
  exitTime: number;
  entry: number;
  exitPrice: number;
  rMultiple: number;
  pnlUsdt: number;
  confidence: number;
  regime: MarketRegime;
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
}

export interface BacktestReport {
  symbols: string[];
  timeframe: Timeframe;
  totalTrades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number;
  profitFactor: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  expectancyR: number;
  finalBalance: number;
  initialBalance: number;
  equityCurve: Array<{ time: number; balance: number }>;
  trades: BacktestTrade[];
  learnedApplied: boolean;
}

export interface IncomingNotificationEvent {
  packageName: string;
  title: string;
  text: string;
  subText?: string;
  timestamp: number;
}

export interface ActivityLog {
  id: string;
  timestamp: number;
  level: 'info' | 'success' | 'warning' | 'error';
  messageFa: string;
}

export const FACTOR_META: Record<FactorId, { labelFa: string; shortFa: string; descriptionFa: string }> = {
  ema_trend: {
    labelFa: 'ساختار EMA و روند',
    shortFa: 'EMA روند',
    descriptionFa: 'چیدمان و شیب میانگین‌های متحرک ۲۰، ۵۰ و ۲۰۰ نسبت به قیمت',
  },
  mtf_alignment: {
    labelFa: 'هم‌جهتی مولتی‌تایم‌فریم',
    shortFa: 'تایم بالا',
    descriptionFa: 'تأیید جهت روند و سوپرترند در تایم‌فریم بالاتر (HTF)',
  },
  macd_momentum: {
    labelFa: 'مومنتوم MACD',
    shortFa: 'MACD',
    descriptionFa: 'تقاطع خط MACD/سیگنال، شتاب هیستوگرام و موقعیت خط صفر',
  },
  rsi_stoch: {
    labelFa: 'RSI و استوکاستیک',
    shortFa: 'RSI/Stoch',
    descriptionFa: 'اشباع خرید/فروش در بازار رنج و اصلاح مومنتوم در بازار رونددار',
  },
  divergence: {
    labelFa: 'واگرایی RSI (Divergence)',
    shortFa: 'واگرایی',
    descriptionFa: 'تشخیص واگرایی معمولی و مخفی بین پیوت‌های قیمت و RSI',
  },
  volatility_bands: {
    labelFa: 'بولینگر و سوپرترند',
    shortFa: 'باند/نوسان',
    descriptionFa: 'موقعیت در باندهای بولینگر، فشردگی (Squeeze) و جهت Supertrend',
  },
  volume_flow: {
    labelFa: 'جریان حجم، OBV و VWAP',
    shortFa: 'حجم/VWAP',
    descriptionFa: 'نسبت حجم، شیب OBV، شاخص MFI و موقعیت قیمت نسبت به VWAP',
  },
  market_structure: {
    labelFa: 'ساختار بازار و اسمارت‌مانی',
    shortFa: 'اسمارت‌مانی',
    descriptionFa: 'شکست ساختار (BOS/CHoCH)، سطوح حمایت/مقاومت، Order Block و FVG',
  },
  candle_patterns: {
    labelFa: 'الگوهای کندلی پرایس‌اکشن',
    shortFa: 'پرایس‌اکشن',
    descriptionFa: 'انگلفینگ، پین‌بار/چکش و ستاره صبحگاهی/شامگاهی با تأیید حجم',
  },
};

export const REGIME_LABEL_FA: Record<MarketRegime, string> = {
  TRENDING_UP: 'روند صعودی',
  TRENDING_DOWN: 'روند نزولی',
  RANGING: 'بازار رنج',
  HIGH_VOLATILITY: 'نوسان شدید',
};

export const DEFAULT_WATCHLIST = [
  'BTCUSDT',
  'ETHUSDT',
  'SOLUSDT',
  'BNBUSDT',
  'XRPUSDT',
  'TONUSDT',
  'DOGEUSDT',
  'ADAUSDT',
];

export const COIN_NAME_FA: Record<string, string> = {
  BTCUSDT: 'بیت‌کوین',
  ETHUSDT: 'اتریوم',
  SOLUSDT: 'سولانا',
  BNBUSDT: 'بی‌ان‌بی',
  XRPUSDT: 'ریپل',
  TONUSDT: 'تون‌کوین',
  DOGEUSDT: 'دوج‌کوین',
  ADAUSDT: 'کاردانو',
  AVAXUSDT: 'آوالانچ',
  LINKUSDT: 'چین‌لینک',
  TRXUSDT: 'ترون',
  NEARUSDT: 'نیر',
  SUIUSDT: 'سویی',
  PEPEUSDT: 'پپه',
  LTCUSDT: 'لایت‌کوین',
};
