export type Timeframe = '5m' | '15m' | '1h' | '4h';

export type CandleInterval = '5m' | '15m' | '1h' | '4h' | '1d';

export type SignalSide = 'LONG' | 'SHORT' | 'NEUTRAL';

export type SignalGrade = 'A+' | 'A' | 'B' | 'C';

export type MarketRegime = 'TRENDING_UP' | 'TRENDING_DOWN' | 'RANGING' | 'HIGH_VOLATILITY';

export type ExchangeId = 'toobit' | 'binance' | 'bybit';

export type MarketProviderId = ExchangeId | 'okx' | 'kucoin' | 'mexc';

export type MarketType = 'futures' | 'spot';

export type DataSourceMode = 'auto' | MarketProviderId | 'simulated';

export type DataSourceOrigin = MarketProviderId | 'simulated';

export type ExecutionMode = 'paper' | 'live';

/** Controls which signal sources are auto-executed (configured separately for Demo & Live/Toobit) */
export type TradeExecutionSource = 'ai_only' | 'channel_only' | 'both' | 'off';

export type CoinArchetype = 'MAJOR' | 'LARGE_ALT' | 'MID_ALT' | 'MEME_MICRO';

export type TradingSessionId =
  | 'ASIA'
  | 'LONDON_OPEN'
  | 'LONDON'
  | 'NY_LONDON_OVERLAP'
  | 'NEW_YORK'
  | 'DEAD_ZONE'
  | 'WEEKEND';

export type FuturesQuadrant =
  | 'LONG_BUILDUP'
  | 'SHORT_COVERING'
  | 'SHORT_BUILDUP'
  | 'LONG_LIQUIDATION'
  | 'NEUTRAL';

export type SignalSource = 'ai' | 'telegram' | 'bale' | 'notification' | 'manual';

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
  | 'ichimoku_cloud'
  | 'macd_momentum'
  | 'rsi_stoch'
  | 'divergence'
  | 'volatility_bands'
  | 'volume_flow'
  | 'market_structure'
  | 'liquidity_sweep'
  | 'fib_confluence'
  | 'candle_patterns'
  | 'hurst_entropy'
  | 'orderbook_flow'
  | 'derivatives_pressure'
  | 'cross_asset_alpha';

export type FactorFamily = 'trend' | 'momentum' | 'structure' | 'flow' | 'quant';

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
  marketTypeUsed: MarketType;
  fundingRate?: number;
  updatedAt: number;
}

export interface FactorResult {
  id: FactorId;
  family: FactorFamily;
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

export interface OrderBookSnapshot {
  bestBid: number;
  bestAsk: number;
  spreadBps: number;
  /** Distance-decayed, spoof-capped Order Book Imbalance in [-1, +1] */
  weightedObi: number;
  bidWallNear: boolean;
  askWallNear: boolean;
  source: MarketProviderId;
  updatedAt: number;
}

export interface DerivativesSnapshot {
  openInterest?: number;
  oiChangePct?: number;
  longShortRatio?: number;
  fundingRate?: number;
  source: MarketProviderId;
  updatedAt: number;
}

export interface CrossAssetContext {
  btcCorr: number;
  btcBetaUp: number;
  btcBetaDown: number;
  idiosyncraticAlphaPct: number;
  btcLeadLagPct: number;
  btcTrendDir: -1 | 0 | 1;
  breadthBullPct: number;
  dispersionPct: number;
  ready: boolean;
}

export interface ApexMetrics {
  archetype: CoinArchetype;
  archetypeLabelFa: string;
  hurst: number;
  entropy: number;
  predictabilityPct: number;
  efficiencyRatio: number;
  choppiness: number;
  garmanKlassVolPct: number;
  volRatio: number;
  zScore: number;
  skewness: number;
  vpin: number;
  avwapHigh: number;
  avwapLow: number;
  session: TradingSessionId;
  sessionLabelFa: string;
  isWeekend: boolean;
  liquidityMult: number;
  futuresQuadrant: FuturesQuadrant;
  futuresQuadrantFa: string;
  orderBook?: OrderBookSnapshot;
  derivatives?: DerivativesSnapshot;
  crossAsset?: CrossAssetContext;
}

export interface ShadowSetup {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  side: 'LONG' | 'SHORT';
  grade: SignalGrade;
  confidence: number;
  rawScore: number;
  regime: MarketRegime;
  archetype: CoinArchetype;
  session: TradingSessionId;
  entryBarTime: number;
  createdAt: number;
  entry: number;
  stopLoss: number;
  target: number;
  targetR: number;
  factorScores: Partial<Record<FactorId, number>>;
}

export interface ShadowStats {
  evaluated: number;
  wouldWin: number;
  wouldLoss: number;
  missedR: number;
  avoidedLossR: number;
  byGrade: Record<SignalGrade, BucketStats>;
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
  squeezeOn: boolean;
  vwap: number;
  pocPrice: number;
  cvdSlope: number;
  mfi14: number;
  cci20: number;
  supertrendDir: 1 | -1;
  supertrendValue: number;
  ichimokuTenkan: number;
  ichimokuKijun: number;
  ichimokuSpanA: number;
  ichimokuSpanB: number;
  relativeVolume: number;
  obvSlope: number;
  fundingRate?: number;
}

export interface AnalysisResult {
  symbol: string;
  timeframe: Timeframe;
  higherTimeframe: CandleInterval;
  macroTimeframe: CandleInterval;
  /** Timestamp (sec) of the latest analyzed candle — used to avoid reopening on same candle */
  barTime: number;
  timestamp: number;
  source: DataSourceOrigin;
  marketTypeUsed: MarketType;
  price: number;
  side: SignalSide;
  /** Underlying lean even if filtered out to NEUTRAL */
  candidateSide: 'LONG' | 'SHORT';
  grade: SignalGrade;
  /** Raw ensemble score before logistic calibration, roughly [-1, +1] */
  rawScore: number;
  /** Calibrated probability/confidence in [0, 100] */
  confidence: number;
  /** Agreement among non-neutral factors in [0, 100] */
  consensusPct: number;
  /** Number of independent factor families (out of 4) agreeing with candidateSide */
  familiesAgreed: number;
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
  sweepFa: string | null;
  fibZoneFa: string | null;
  reasonsFa: string[];
  warningsFa: string[];
  filterReasonsFa: string[];
  /** Fort APEX statistical physics, microstructure & cross-asset snapshot */
  apex?: ApexMetrics;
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
  grade?: SignalGrade;
  archetype?: CoinArchetype;
  session?: TradingSessionId;
  /** True when opened in demo as a low-score/exploration test below normal quality threshold */
  isLowScoreTest?: boolean;
  source: SignalSource;
  channelName?: string;
  priceSource?: DataSourceOrigin;
  status: SignalStatus;
  createdAt: number;
  activatedAt?: number;
  closedAt?: number;
  /** Candle time (sec) when signal was generated */
  entryBarTime?: number;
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

export interface BucketStats {
  wins: number;
  losses: number;
  totalR: number;
  totalPnlUsdt: number;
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
  grossProfitUsdt?: number;
  grossLossUsdt?: number;
  approvedCount: number;
  rejectedCount: number;
  /** Counterfactual: how trades from this channel performed when Fort AI agreed vs rejected */
  aiApprovedWins?: number;
  aiApprovedLosses?: number;
  aiApprovedR?: number;
  aiRejectedWins?: number;
  aiRejectedLosses?: number;
  aiRejectedR?: number;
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
  /** Regime-specific weights for each of the 12 factors */
  weights: Record<MarketRegime, Record<FactorId, number>>;
  /** Global performance statistics per factor */
  factorStats: Record<FactorId, FactorStats>;
  /** Learned performance per market regime */
  regimeStats: Record<MarketRegime, BucketStats>;
  /** Learned performance per coin symbol */
  symbolStats: Record<string, BucketStats>;
  /** Learned performance per signal quality grade (A+, A, B, C) */
  gradeStats: Record<SignalGrade, BucketStats>;
  /** Learned performance per coin archetype (MAJOR, LARGE_ALT, MID_ALT, MEME_MICRO) */
  archetypeStats: Record<CoinArchetype, BucketStats>;
  /** Learned performance per UTC trading session */
  sessionStats: Partial<Record<TradingSessionId, BucketStats>>;
  /** Counterfactual shadow evaluation of skipped / low-score setups (eliminates selection bias) */
  shadowStats: ShadowStats;
  /** Currently tracked shadow setups awaiting virtual TP/SL resolution */
  shadowSetups: ShadowSetup[];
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
  minSignalGrade: SignalGrade;
  moveSlToBreakevenOnTp1: boolean;
  trailingAfterTp1: boolean;
  autoExecuteAiSignals: boolean;
  /** In paper/demo mode, open EVERY valid AI signal without capping at maxOpenTrades */
  paperOpenAllSignals: boolean;
  /** In paper/demo mode, also test lower-score setups (half risk) to see if they profit & learn */
  paperOpenLowScore: boolean;
  autoExecuteChannelSignals: boolean;
  /** When true, open EVERY incoming channel signal even if Fort AI gives REJECT/low score (still records AI verdict for comparison) */
  channelOpenAllWithoutFilter: boolean;
  minChannelAiScore: number;
  feeRatePct: number;
  slippagePct: number;
  signalExpiryHours: number;
}

export interface AppSettings {
  settingsVersion: number;
  executionMode: ExecutionMode;
  /** Which sources auto-execute in Demo/Paper mode */
  paperTradeSource: TradeExecutionSource;
  /** Which sources auto-execute when connected to Live exchange (Toobit/Binance/Bybit) */
  liveTradeSource: TradeExecutionSource;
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
  bale: TelegramConfig;
  notificationListener: NotificationListenerConfig;
}

export interface BacktestTrade {
  symbol: string;
  side: 'LONG' | 'SHORT';
  grade: SignalGrade;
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

export const FACTOR_META: Record<
  FactorId,
  { family: FactorFamily; labelFa: string; shortFa: string; descriptionFa: string }
> = {
  ema_trend: {
    family: 'trend',
    labelFa: 'ساختار EMA و روند',
    shortFa: 'EMA روند',
    descriptionFa: 'چیدمان، شیب و فاصله قیمت نسبت به EMA 20، 50 و 200',
  },
  mtf_alignment: {
    family: 'trend',
    labelFa: 'هم‌جهتی ۳ تایم‌فریم (MTF)',
    shortFa: '۳ تایم‌فریم',
    descriptionFa: 'تأیید جهت همزمان در تایم میانی (HTF) و تایم کلان (Macro)',
  },
  ichimoku_cloud: {
    family: 'trend',
    labelFa: 'ابر ایچیموکو (Ichimoku)',
    shortFa: 'ایچیموکو',
    descriptionFa: 'موقعیت قیمت نسبت به کومو، تقاطع تنکان/کیجون، چرخش ابر و چیکواسپن',
  },
  macd_momentum: {
    family: 'momentum',
    labelFa: 'مومنتوم MACD',
    shortFa: 'MACD',
    descriptionFa: 'تقاطع MACD/سیگنال، شتاب هیستوگرام و موقعیت خط صفر',
  },
  rsi_stoch: {
    family: 'momentum',
    labelFa: 'RSI و استوکاستیک',
    shortFa: 'RSI/Stoch',
    descriptionFa: 'اشباع خرید/فروش در بازار رنج و اصلاح مومنتوم در بازار رونددار',
  },
  divergence: {
    family: 'momentum',
    labelFa: 'واگرایی RSI (Divergence)',
    shortFa: 'واگرایی',
    descriptionFa: 'تشخیص واگرایی معمولی و مخفی بین پیوت‌های قیمت و RSI',
  },
  volatility_bands: {
    family: 'flow',
    labelFa: 'بولینگر، کلتنر و TTM Squeeze',
    shortFa: 'اسکوییز/باند',
    descriptionFa: 'فشردگی بولینگر داخل کانال کلتنر (TTM Squeeze) و جهت Supertrend',
  },
  volume_flow: {
    family: 'flow',
    labelFa: 'حجم، CVD، POC و VWAP',
    shortFa: 'حجم/CVD/POC',
    descriptionFa: 'تخمین دلتای تجمعی حجم (CVD)، نقطه کنترل حجم (POC)، OBV، MFI و VWAP',
  },
  market_structure: {
    family: 'structure',
    labelFa: 'ساختار بازار و اسمارت‌مانی',
    shortFa: 'اسمارت‌مانی',
    descriptionFa: 'شکست ساختار (BOS/CHoCH)، سطوح حمایت/مقاومت، Order Block و FVG',
  },
  liquidity_sweep: {
    family: 'structure',
    labelFa: 'شکار نقدینگی (Liquidity Sweep)',
    shortFa: 'شکار استاپ',
    descriptionFa: 'تشخیص جمع‌آوری استاپ پشت سقف/کف قبلی و بازگشت قوی با حجم (Spring/Upthrust)',
  },
  fib_confluence: {
    family: 'structure',
    labelFa: 'فیبوناچی و گلدن پاکت (OTE)',
    shortFa: 'فیبوناچی',
    descriptionFa: 'واکنش قیمت در محدوده طلایی 0.618–0.65 و OTE (0.5–0.786) موج قبلی',
  },
  candle_patterns: {
    family: 'structure',
    labelFa: 'الگوهای کندلی پرایس‌اکشن',
    shortFa: 'پرایس‌اکشن',
    descriptionFa: 'انگلفینگ، پین‌بار/چکش، ستاره صبحگاهی/شامگاهی و شکست اینسایدبار با حجم',
  },
  hurst_entropy: {
    family: 'quant',
    labelFa: 'فیزیک بازار (هرست و آنتروپی)',
    shortFa: 'هرست/آنتروپی',
    descriptionFa: 'نمای هرست (رونددار در برابر بازگشتی)، آنتروپی جایگشتی، کافمن، چاپی‌نس و Anchored VWAP',
  },
  orderbook_flow: {
    family: 'flow',
    labelFa: 'عمق دفتر سفارش (OBI) و اسپرد',
    shortFa: 'دفتر سفارش',
    descriptionFa: 'عدم‌تعادل دفتر سفارش وزن‌دار (مقاوم در برابر اسپوفینگ)، اسپرد و جریان VPIN',
  },
  derivatives_pressure: {
    family: 'quant',
    labelFa: 'ماتریس مشتقات (OI × فاندینگ)',
    shortFa: 'مشتقات/OI',
    descriptionFa: 'تحلیل ۴ ربع Open Interest و قیمت، فاندینگ‌ریت و نسبت لانگ به شورت برای شکار اسکوئیز',
  },
  cross_asset_alpha: {
    family: 'quant',
    labelFa: 'آلفای مستقل و همبستگی BTC',
    shortFa: 'آلفا/BTC',
    descriptionFa: 'بتای نامتقارن صعودی/نزولی نسبت به بیت‌کوین، تاخیر پیشرو (Lead-Lag) و وسعت بازار',
  },
};

export const REGIME_LABEL_FA: Record<MarketRegime, string> = {
  TRENDING_UP: 'روند صعودی',
  TRENDING_DOWN: 'روند نزولی',
  RANGING: 'بازار رنج',
  HIGH_VOLATILITY: 'نوسان شدید',
};

export const PROVIDER_LABEL: Record<DataSourceOrigin, string> = {
  toobit: 'Toobit',
  binance: 'Binance',
  bybit: 'Bybit',
  okx: 'OKX',
  kucoin: 'KuCoin',
  mexc: 'MEXC',
  simulated: 'شبیه‌سازی',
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
  SHIBUSDT: 'شیبا',
  FLOKIUSDT: 'فلوکی',
  BONKUSDT: 'بونک',
  LTCUSDT: 'لایت‌کوین',
  NOTUSDT: 'نات‌کوین',
  DOTUSDT: 'پولکادات',
  ARBUSDT: 'آربیتروم',
  OPUSDT: 'اپتیمیزم',
  APTUSDT: 'اپتوس',
  INJUSDT: 'اینجکتیو',
  UNIUSDT: 'یونی‌سواپ',
  AAVEUSDT: 'آوه',
  WIFUSDT: 'ویف',
  BCHUSDT: 'بیت‌کوین کش',
  ETCUSDT: 'اتریوم کلاسیک',
  XLMUSDT: 'استلار',
  FILUSDT: 'فایل‌کوین',
  ATOMUSDT: 'کازماس',
};
