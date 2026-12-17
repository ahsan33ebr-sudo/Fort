import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Brain,
  CandlestickChart as ChartIcon,
  LayoutDashboard,
  Radio,
  Settings,
  Shield,
  WifiOff,
} from 'lucide-react';
import {
  PROVIDER_LABEL,
  type AIBrainState,
  type ActivityLog,
  type AnalysisResult,
  type AppSettings,
  type BacktestReport,
  type Candle,
  type ChannelStats,
  type DataSourceOrigin,
  type IncomingNotificationEvent,
  type LearningLesson,
  type ParsedChannelSignal,
  type TickerInfo,
  type Timeframe,
  type TrackedSignal,
  type TradeExecutionSource,
} from './types/trading';
import { analyzeMarket, getHigherTimeframe, getMacroTimeframe } from './engine/analyzer';
import { computeCrossAssetContext, computeMarketBreadth } from './engine/apexMicrostructure';
import { runWalkForwardBacktest } from './engine/backtester';
import {
  computeDynamicRiskMultiplier,
  createInitialBrain,
  enqueueShadowSetup,
  evaluateShadowSetups,
  learnFromClosedSignal,
} from './engine/learner';
import { parseChannelSignal, verifyChannelSignal } from './engine/signalParser';
import {
  closeSignalManually,
  createSignalFromAnalysis,
  createSignalFromChannel,
  evaluateSignalStep,
  isSignalOpen,
} from './engine/tracker';
import { placeLiveExchangeOrder, validatePreTradeSafety } from './services/exchanges';
import {
  buildTickerFromCandles,
  clearExchangeCooldowns,
  fetchCandles,
  fetchDerivativesSnapshot,
  fetchFundingRate,
  fetchOrderBookSnapshot,
  mapWithConcurrency,
  normalizeUserSymbolInput,
  validateAndLookupSymbol,
} from './services/marketData';
import {
  checkNotificationListenerPermission,
  configureNativeSignalListener,
  drainPendingSignalNotifications,
  sendAlertNotification,
  setScreenWakeLock,
  startKeepAlive,
  stopKeepAlive,
  subscribeSignalNotifications,
  updateKeepAlive,
} from './services/nativeBridge';
import {
  BALE_PACKAGE_ID,
  createDefaultSettings,
  loadPersistedState,
  saveBrain,
  saveChannelStats,
  saveSettings,
  saveSignals,
} from './services/storage';
import { pollBaleUpdates, pollTelegramUpdates } from './services/telegram';
import { formatPrice, formatR, formatUsdt, generateId } from './utils/format';
import { AnalyzerTab } from './components/AnalyzerTab';
import { BrainTab } from './components/BrainTab';
import { ChannelsTab } from './components/ChannelsTab';
import { DashboardTab } from './components/DashboardTab';
import { SettingsTab } from './components/SettingsTab';
import { SignalsTab } from './components/SignalsTab';

type TabId = 'dashboard' | 'analyzer' | 'signals' | 'channels' | 'brain' | 'settings';

export type AddCoinOutcome =
  | { ok: true; symbol: string; messageFa: string }
  | { ok: false; messageFa: string };

export function getActiveTradeSource(s: AppSettings): TradeExecutionSource {
  return s.executionMode === 'paper' ? s.paperTradeSource : s.liveTradeSource;
}

export function shouldAutoOpenAi(s: AppSettings): boolean {
  const src = getActiveTradeSource(s);
  return src === 'ai_only' || src === 'both';
}

export function shouldAutoOpenChannel(s: AppSettings): boolean {
  const src = getActiveTradeSource(s);
  return src === 'channel_only' || src === 'both';
}

export function App() {
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [selectedSymbol, setSelectedSymbol] = useState('ETHUSDT');

  const [settings, setSettings] = useState<AppSettings>(() => createDefaultSettings());
  const [brain, setBrain] = useState<AIBrainState>(() => createInitialBrain());
  const [signals, setSignals] = useState<TrackedSignal[]>([]);
  const [channelStats, setChannelStats] = useState<Record<string, ChannelStats>>({});

  const [candlesBySymbol, setCandlesBySymbol] = useState<Record<string, Candle[]>>({});
  const htfCandlesRef = useRef<Record<string, Candle[]>>({});
  const macroCandlesRef = useRef<Record<string, Candle[]>>({});
  const [tickers, setTickers] = useState<Record<string, TickerInfo>>({});
  const [analyses, setAnalyses] = useState<Record<string, AnalysisResult>>({});
  const [fetchErrors, setFetchErrors] = useState<Record<string, string>>({});
  const [dataOrigin, setDataOrigin] = useState<DataSourceOrigin | 'offline'>('offline');

  const [isScanning, setIsScanning] = useState(false);
  const [countdownSec, setCountdownSec] = useState(45);
  const [lastScanAt, setLastScanAt] = useState<number | null>(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [notifPermissionGranted, setNotifPermissionGranted] = useState(false);

  const [backtestReport, setBacktestReport] = useState<BacktestReport | null>(null);
  const [isBacktesting, setIsBacktesting] = useState(false);

  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [toast, setToast] = useState<{ id: string; text: string; tone: 'info' | 'success' | 'error' } | null>(null);

  const settingsRef = useRef(settings);
  const brainRef = useRef(brain);
  const signalsRef = useRef(signals);
  const candlesRef = useRef(candlesBySymbol);
  const isScanningRef = useRef(false);
  const seenNotifKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    settingsRef.current = settings;
    if (hydrated) saveSettings(settings).catch(() => {});
  }, [settings, hydrated]);

  useEffect(() => {
    brainRef.current = brain;
    if (hydrated) saveBrain(brain).catch(() => {});
  }, [brain, hydrated]);

  useEffect(() => {
    signalsRef.current = signals;
    if (hydrated) saveSignals(signals).catch(() => {});
  }, [signals, hydrated]);

  useEffect(() => {
    if (hydrated) saveChannelStats(channelStats).catch(() => {});
  }, [channelStats, hydrated]);

  useEffect(() => {
    candlesRef.current = candlesBySymbol;
  }, [candlesBySymbol]);

  const pushLog = useCallback((level: ActivityLog['level'], messageFa: string) => {
    setLogs((prev) => [{ id: generateId('log'), timestamp: Date.now(), level, messageFa }, ...prev].slice(0, 80));
  }, []);

  const showToast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = generateId('t');
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 3800);
  }, []);

  // STRICTLY separated portfolio metrics: Fort AI (source === 'ai') vs External Channels (source !== 'ai')
  const {
    realizedPnlUsdt,
    unrealizedPnlUsdt,
    equityUsdt,
    dailyLossPct,
    channelRealizedPnlUsdt,
    channelUnrealizedPnlUsdt,
    channelEquityUsdt,
  } = useMemo(() => {
    let aiRealized = 0;
    let aiUnrealized = 0;
    let aiDailyPnl = 0;
    let chRealized = 0;
    let chUnrealized = 0;
    const dayAgo = Date.now() - 24 * 3600 * 1000;

    for (const s of signals) {
      if (s.executionMode !== 'paper') continue;
      const isAi = s.source === 'ai';
      if (isSignalOpen(s)) {
        if (isAi) {
          aiRealized += s.realizedPnlUsdt;
          aiUnrealized += s.unrealizedPnlUsdt;
        } else {
          chRealized += s.realizedPnlUsdt;
          chUnrealized += s.unrealizedPnlUsdt;
        }
      } else if (s.status === 'WIN' || s.status === 'LOSS') {
        if (isAi) {
          aiRealized += s.totalPnlUsdt;
          if ((s.closedAt ?? s.createdAt) >= dayAgo) aiDailyPnl += s.totalPnlUsdt;
        } else {
          chRealized += s.totalPnlUsdt;
        }
      }
    }
    const aiEquity = Math.max(0, settings.paperInitialBalance + aiRealized + aiUnrealized);
    const chEquity = Math.max(0, settings.paperInitialBalance + chRealized + chUnrealized);
    const lossPct =
      aiDailyPnl < 0 && settings.paperInitialBalance > 0
        ? (Math.abs(aiDailyPnl) / settings.paperInitialBalance) * 100
        : 0;
    return {
      realizedPnlUsdt: aiRealized,
      unrealizedPnlUsdt: aiUnrealized,
      equityUsdt: aiEquity,
      dailyLossPct: lossPct,
      channelRealizedPnlUsdt: chRealized,
      channelUnrealizedPnlUsdt: chUnrealized,
      channelEquityUsdt: chEquity,
    };
  }, [signals, settings.paperInitialBalance]);

  const equityRef = useRef(equityUsdt);
  const channelEquityRef = useRef(channelEquityUsdt);
  const dailyLossRef = useRef(dailyLossPct);
  useEffect(() => {
    equityRef.current = equityUsdt;
    channelEquityRef.current = channelEquityUsdt;
    dailyLossRef.current = dailyLossPct;
  }, [equityUsdt, channelEquityUsdt, dailyLossPct]);

  const lessonsById = useMemo(() => {
    const map: Record<string, LearningLesson> = {};
    for (const l of brain.lessons) map[l.id] = l;
    return map;
  }, [brain.lessons]);

  const updateChannelRecordOnClose = useCallback((sig: TrackedSignal) => {
    if (!sig.channelName || sig.source === 'ai') return;
    if (sig.status !== 'WIN' && sig.status !== 'LOSS') return;
    const chName = sig.channelName;
    const isWin = sig.status === 'WIN';
    const aiApproved =
      sig.channelVerification !== undefined && sig.channelVerification.verdict !== 'REJECT';
    const hasAiVerdict = sig.channelVerification !== undefined;
    setChannelStats((prev) => {
      const cur: ChannelStats = prev[chName] ?? {
        name: chName,
        total: 0,
        wins: 0,
        losses: 0,
        totalR: 0,
        totalPnlUsdt: 0,
        grossProfitUsdt: 0,
        grossLossUsdt: 0,
        approvedCount: 0,
        rejectedCount: 0,
        aiApprovedWins: 0,
        aiApprovedLosses: 0,
        aiApprovedR: 0,
        aiRejectedWins: 0,
        aiRejectedLosses: 0,
        aiRejectedR: 0,
        lastSignalAt: Date.now(),
      };
      return {
        ...prev,
        [chName]: {
          ...cur,
          total: cur.total + 1,
          wins: cur.wins + (isWin ? 1 : 0),
          losses: cur.losses + (isWin ? 0 : 1),
          totalR: Number((cur.totalR + sig.rMultiple).toFixed(2)),
          totalPnlUsdt: Number((cur.totalPnlUsdt + sig.totalPnlUsdt).toFixed(2)),
          grossProfitUsdt: Number(
            ((cur.grossProfitUsdt ?? 0) + (sig.totalPnlUsdt > 0 ? sig.totalPnlUsdt : 0)).toFixed(2)
          ),
          grossLossUsdt: Number(
            ((cur.grossLossUsdt ?? 0) + (sig.totalPnlUsdt < 0 ? Math.abs(sig.totalPnlUsdt) : 0)).toFixed(2)
          ),
          aiApprovedWins: (cur.aiApprovedWins ?? 0) + (hasAiVerdict && aiApproved && isWin ? 1 : 0),
          aiApprovedLosses: (cur.aiApprovedLosses ?? 0) + (hasAiVerdict && aiApproved && !isWin ? 1 : 0),
          aiApprovedR: Number(
            ((cur.aiApprovedR ?? 0) + (hasAiVerdict && aiApproved ? sig.rMultiple : 0)).toFixed(2)
          ),
          aiRejectedWins: (cur.aiRejectedWins ?? 0) + (hasAiVerdict && !aiApproved && isWin ? 1 : 0),
          aiRejectedLosses: (cur.aiRejectedLosses ?? 0) + (hasAiVerdict && !aiApproved && !isWin ? 1 : 0),
          aiRejectedR: Number(
            ((cur.aiRejectedR ?? 0) + (hasAiVerdict && !aiApproved ? sig.rMultiple : 0)).toFixed(2)
          ),
          lastSignalAt: Date.now(),
        },
      };
    });
  }, []);

  const recordChannelDecision = useCallback((channelName: string, approved: boolean) => {
    setChannelStats((prev) => {
      const cur: ChannelStats = prev[channelName] ?? {
        name: channelName,
        total: 0,
        wins: 0,
        losses: 0,
        totalR: 0,
        totalPnlUsdt: 0,
        approvedCount: 0,
        rejectedCount: 0,
        lastSignalAt: Date.now(),
      };
      return {
        ...prev,
        [channelName]: {
          ...cur,
          approvedCount: cur.approvedCount + (approved ? 1 : 0),
          rejectedCount: cur.rejectedCount + (approved ? 0 : 1),
          lastSignalAt: Date.now(),
        },
      };
    });
  }, []);

  // Open signal from AI analysis (manual or auto-execute)
  const openSignalFromAnalysis = useCallback(
    async (
      analysis: AnalysisResult,
      sideOverride?: 'LONG' | 'SHORT',
      isAuto = false,
      isLowScoreTest = false
    ) => {
      const curSettings = settingsRef.current;
      const curSignals = signalsRef.current;
      const openList = curSignals.filter(isSignalOpen);
      const isPaper = curSettings.executionMode === 'paper';
      const side: 'LONG' | 'SHORT' =
        sideOverride ?? (analysis.side === 'NEUTRAL' ? analysis.candidateSide : analysis.side);

      // In Demo, Fort AI and external channels can hold the same coin simultaneously for fair comparison;
      // in Live exchange mode, enforce strict 1 open position per symbol across all sources.
      const dupOpen = isPaper
        ? openList.some((s) => s.source === 'ai' && s.symbol === analysis.symbol)
        : openList.some((s) => s.symbol === analysis.symbol);
      if (dupOpen) {
        if (!isAuto) showToast(`روی ${analysis.symbol} یک معامله فعال ربات وجود دارد.`, 'error');
        return;
      }

      // Avoid auto-reopening on the exact same candle if an AI signal on this (symbol, side) already ran
      if (
        isAuto &&
        curSignals.some(
          (s) =>
            s.source === 'ai' &&
            s.symbol === analysis.symbol &&
            s.side === side &&
            s.entryBarTime === analysis.barTime
        )
      ) {
        return;
      }

      const bypassDemoLimits = isPaper && curSettings.risk.paperOpenAllSignals;
      const aiOpenCount = openList.filter((s) => (isPaper ? s.source === 'ai' : true)).length;
      const gate = validatePreTradeSafety({
        side,
        entry: analysis.entry,
        stopLoss: analysis.stopLoss,
        takeProfits: analysis.takeProfits,
        openCount: aiOpenCount,
        dailyLossPct: dailyLossRef.current,
        risk: curSettings.risk,
        marketType: curSettings.marketType,
        isLive: !isPaper,
        bypassDemoLimits,
      });
      if (!gate.allowed) {
        if (!isAuto) showToast(gate.reasonFa ?? 'شرایط مدیریت ریسک برقرار نیست', 'error');
        pushLog('warning', `${analysis.symbol}: ${gate.reasonFa}`);
        return;
      }

      // Keep risk sizing consistent in demo even when testing many signals simultaneously
      const sizingBalance = isPaper
        ? Math.max(curSettings.paperInitialBalance, equityRef.current)
        : Math.max(equityRef.current, 100);
      const riskMultiplier = computeDynamicRiskMultiplier(analysis, brainRef.current, isLowScoreTest);

      const candidate = createSignalFromAnalysis({
        analysis,
        sideOverride: side,
        balanceUsdt: sizingBalance,
        risk: curSettings.risk,
        executionMode: curSettings.executionMode,
        riskMultiplier,
        isLowScoreTest,
      });

      if (!isPaper) {
        const res = await placeLiveExchangeOrder({
          exchange: curSettings.exchange,
          marketType: curSettings.marketType,
          credentials: curSettings.credentials[curSettings.exchange],
          symbol: candidate.symbol,
          side: candidate.side,
          entry: candidate.entry,
          stopLoss: candidate.initialStopLoss,
          takeProfit: candidate.takeProfits[1] ?? candidate.takeProfits[0],
          notionalUsdt: candidate.notionalUsdt,
          quantity: candidate.quantity,
          leverage: candidate.leverage,
          isMarket: true,
        });
        if (!res.ok) {
          showToast(res.messageFa, 'error');
          pushLog('error', `خطا در ارسال سفارش واقعی ${candidate.symbol}: ${res.messageFa}`);
          return;
        }
        candidate.exchangeOrderId = res.orderId;
        candidate.exchangeUsed = curSettings.exchange;
        pushLog('success', res.messageFa);
      }

      setSignals((prev) => {
        const updated = [candidate, ...prev];
        signalsRef.current = updated;
        return updated;
      });

      const srcTag = PROVIDER_LABEL[analysis.source];
      const testTag = isLowScoreTest ? ' [تست امتیاز پایین ۰.۵x]' : '';
      const msg = `${isAuto ? 'ورود خودکار ' : ''}${candidate.symbol} (${candidate.side} · گرید ${analysis.grade}${testTag}) در ${formatPrice(candidate.entry)} [${srcTag}] · SL: ${formatPrice(candidate.initialStopLoss)} · TP1: ${formatPrice(candidate.takeProfits[0])}`;
      pushLog('success', msg);
      if (!isAuto) showToast(`سیگنال ${candidate.symbol} باز شد و در حال پایش SL/TP است.`, 'success');
      if (curSettings.alertsEnabled) {
        sendAlertNotification(`سیگنال ${analysis.grade}: ${candidate.symbol} ${candidate.side}`, msg).catch(() => {});
      }
    },
    [pushLog, showToast]
  );

  // Verify a parsed channel signal with Fort AI
  const verifyChannelWithAI = useCallback(async (parsed: ParsedChannelSignal) => {
    const curSettings = settingsRef.current;
    const htf = getHigherTimeframe(curSettings.timeframe);
    const macro = getMacroTimeframe(curSettings.timeframe);
    let candles = candlesRef.current[parsed.symbol];
    let source: DataSourceOrigin | null = candles && candles.length > 0 ? tickers[parsed.symbol]?.source ?? null : null;
    if (!candles || candles.length < 60 || !source) {
      const fetched = await fetchCandles({
        symbol: parsed.symbol,
        timeframe: curSettings.timeframe,
        mode: curSettings.dataSourceMode,
        preferredExchange: curSettings.exchange,
        marketType: curSettings.marketType,
        ignoreCooldown: true,
      });
      candles = fetched.candles;
      source = fetched.source;
    }
    const htfFetched =
      source
        ? await fetchCandles({
            symbol: parsed.symbol,
            timeframe: htf,
            mode: curSettings.dataSourceMode,
            preferredExchange: curSettings.exchange,
            marketType: curSettings.marketType,
            limit: 120,
          }).catch(() => null)
        : null;
    const macroFetched =
      source && macro !== htf
        ? await fetchCandles({
            symbol: parsed.symbol,
            timeframe: macro,
            mode: curSettings.dataSourceMode,
            preferredExchange: curSettings.exchange,
            marketType: curSettings.marketType,
            limit: 100,
          }).catch(() => null)
        : htfFetched;

    const analysis =
      source && candles.length >= 60
        ? analyzeMarket({
            symbol: parsed.symbol,
            timeframe: curSettings.timeframe,
            candles,
            htfCandles: htfFetched?.candles,
            macroCandles: macroFetched?.candles,
            source,
            marketTypeUsed: curSettings.marketType,
            brain: brainRef.current,
            minConfidence: curSettings.risk.minConfidence,
            minRiskReward: curSettings.risk.minRiskReward,
            minSignalGrade: curSettings.risk.minSignalGrade,
          })
        : null;
    const marketPrice = candles[candles.length - 1]?.close ?? parsed.entry ?? 0;
    const verification = verifyChannelSignal(parsed, analysis, marketPrice);
    return { verification, analysis, marketPrice };
  }, [tickers]);

  // Open channel signal (manual or from Telegram/Notification listener)
  const handleChannelSignal = useCallback(
    async (parsed: ParsedChannelSignal, autoMode: boolean) => {
      const curSettings = settingsRef.current;
      const { verification, analysis, marketPrice } = await verifyChannelWithAI(parsed);
      if (marketPrice <= 0) {
        if (!autoMode) showToast(`قیمت زنده ${parsed.symbol} دریافت نشد.`, 'error');
        return;
      }

      const approved =
        verification.verdict !== 'REJECT' && verification.score >= curSettings.risk.minChannelAiScore;
      recordChannelDecision(parsed.channelName, approved);

      const isPaper = curSettings.executionMode === 'paper';
      const channelSourceAllowed = shouldAutoOpenChannel(curSettings);
      const bypassAiFilter = curSettings.risk.channelOpenAllWithoutFilter;

      if (autoMode && !channelSourceAllowed) {
        pushLog(
          'info',
          `سیگنال کانال «${parsed.channelName}» (${parsed.symbol} ${parsed.side}) ثبت شد ولی در حالت ${isPaper ? 'دمو' : 'زنده'} اجرای خودکار کانال‌ها خاموش است (امتیاز AI=${verification.score}).`
        );
        return;
      }

      if (autoMode && !approved && !bypassAiFilter) {
        pushLog(
          'warning',
          `سیگنال کانال «${parsed.channelName}» (${parsed.symbol} ${parsed.side}) توسط AI رد شد (امتیاز ${verification.score}) — ${verification.verdictLabelFa}`
        );
        if (curSettings.alertsEnabled) {
          sendAlertNotification(
            `سیگنال کانال (${verification.verdictLabelFa})`,
            `${parsed.symbol} ${parsed.side} از ${parsed.channelName} · امتیاز ${verification.score}`
          ).catch(() => {});
        }
        return;
      }

      const openList = signalsRef.current.filter(isSignalOpen);
      // In Demo, allow AI and EACH channel to hold the same coin simultaneously so results compare cleanly!
      const dupOpen = isPaper
        ? openList.some(
            (s) =>
              s.source !== 'ai' &&
              s.channelName === parsed.channelName &&
              s.symbol === parsed.symbol
          )
        : openList.some((s) => s.symbol === parsed.symbol);
      if (dupOpen) {
        if (!autoMode) showToast(`معامله باز روی ${parsed.symbol} برای این کانال از قبل فعال است.`, 'error');
        return;
      }

      const sizingBalance = isPaper
        ? Math.max(curSettings.paperInitialBalance, channelEquityRef.current)
        : Math.max(equityRef.current, 100);
      const candidate = createSignalFromChannel({
        parsed,
        marketPrice,
        timeframe: curSettings.timeframe,
        analysis,
        verification,
        balanceUsdt: sizingBalance,
        risk: curSettings.risk,
        executionMode: curSettings.executionMode,
      });

      const gate = validatePreTradeSafety({
        side: candidate.side,
        entry: candidate.entry,
        stopLoss: candidate.initialStopLoss,
        takeProfits: candidate.takeProfits,
        openCount: openList.filter((s) => (isPaper ? s.source !== 'ai' : true)).length,
        dailyLossPct: isPaper ? 0 : dailyLossRef.current,
        risk: curSettings.risk,
        marketType: curSettings.marketType,
        isLive: !isPaper,
        bypassDemoLimits: isPaper,
      });
      if (!gate.allowed) {
        if (!autoMode) showToast(gate.reasonFa ?? 'محدودیت مدیریت ریسک', 'error');
        pushLog('warning', `کانال ${parsed.channelName}: ${gate.reasonFa}`);
        return;
      }

      if (!isPaper) {
        const res = await placeLiveExchangeOrder({
          exchange: curSettings.exchange,
          marketType: curSettings.marketType,
          credentials: curSettings.credentials[curSettings.exchange],
          symbol: candidate.symbol,
          side: candidate.side,
          entry: candidate.entry,
          stopLoss: candidate.initialStopLoss,
          takeProfit: candidate.takeProfits[0] ?? candidate.entry,
          notionalUsdt: candidate.notionalUsdt,
          quantity: candidate.quantity,
          leverage: candidate.leverage,
          isMarket: parsed.isMarket,
        });
        if (!res.ok) {
          if (!autoMode) showToast(res.messageFa, 'error');
          pushLog('error', `رد سفارش کانال ${parsed.symbol}: ${res.messageFa}`);
          return;
        }
        candidate.exchangeOrderId = res.orderId;
        candidate.exchangeUsed = curSettings.exchange;
      }

      setSignals((prev) => {
        const updated = [candidate, ...prev];
        signalsRef.current = updated;
        return updated;
      });
      pushLog(
        'success',
        `سیگنال کانال «${parsed.channelName}» اجرا شد: ${candidate.symbol} ${candidate.side} (امتیاز AI: ${verification.score})`
      );
      if (!autoMode) showToast(`سیگنال ${candidate.symbol} از کانال باز شد.`, 'success');
    },
    [pushLog, recordChannelDecision, showToast, verifyChannelWithAI]
  );

  // Process incoming Android notification
  const processIncomingNotification = useCallback(
    async (ev: IncomingNotificationEvent) => {
      const cfg = settingsRef.current.notificationListener;
      if (!cfg.enabled) return;
      if (cfg.allowedPackages.length > 0 && !cfg.allowedPackages.includes(ev.packageName)) return;

      const combined = `${ev.title ?? ''}\n${ev.text ?? ''}`;
      if (cfg.channelKeywords.length > 0) {
        const normFa = (s: string) =>
          s.toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ').trim();
        const hay = normFa(`${ev.title ?? ''} ${ev.subText ?? ''} ${ev.text ?? ''}`);
        const hit = cfg.channelKeywords.some((kw) => {
          const n = normFa(kw);
          return n.length > 0 && hay.includes(n);
        });
        if (!hit) return;
      }

      const dedupKey = `${ev.packageName}:${ev.title}:${ev.text.slice(0, 80)}`;
      if (seenNotifKeysRef.current.has(dedupKey)) return;
      seenNotifKeysRef.current.add(dedupKey);
      if (seenNotifKeysRef.current.size > 200) {
        const first = seenNotifKeysRef.current.values().next().value;
        if (first) seenNotifKeysRef.current.delete(first);
      }

      const isBale = ev.packageName === BALE_PACKAGE_ID;
      const fallbackTitle = isBale ? 'کانال بله' : 'اعلان اندروید';
      const parsed = parseChannelSignal(combined, ev.title || fallbackTitle, isBale ? 'bale' : 'notification');
      if (parsed) {
        await handleChannelSignal(parsed, true);
      }
    },
    [handleChannelSignal]
  );

  // Poll Telegram Bot API
  const pollTelegramNow = useCallback(async () => {
    const tg = settingsRef.current.telegram;
    if (!tg.botToken.trim()) return;
    const { messages, nextOffset, error } = await pollTelegramUpdates({
      botToken: tg.botToken,
      offset: tg.lastUpdateId,
      channelFilter: tg.channelFilter,
    });
    if (error) {
      pushLog('warning', `خطا در دریافت پیام‌های تلگرام: ${error}`);
      return;
    }
    if (nextOffset !== tg.lastUpdateId) {
      setSettings((prev) => ({
        ...prev,
        telegram: { ...prev.telegram, lastUpdateId: nextOffset },
      }));
    }
    for (const m of messages) {
      const parsed = parseChannelSignal(m.text, m.chatTitle, 'telegram');
      if (parsed) {
        await handleChannelSignal(parsed, true);
      }
    }
    if (messages.length > 0) {
      pushLog('info', `${messages.length} پیام جدید از تلگرام بررسی شد.`);
    }
  }, [handleChannelSignal, pushLog]);

  // Poll Bale Bot API (tapi.bale.ai)
  const pollBaleNow = useCallback(async () => {
    const bale = settingsRef.current.bale;
    if (!bale.botToken.trim()) return;
    const { messages, nextOffset, error } = await pollBaleUpdates({
      botToken: bale.botToken,
      offset: bale.lastUpdateId,
      channelFilter: bale.channelFilter,
    });
    if (error) {
      pushLog('warning', `خطا در دریافت پیام‌های بله: ${error}`);
      return;
    }
    if (nextOffset !== bale.lastUpdateId) {
      setSettings((prev) => ({
        ...prev,
        bale: { ...prev.bale, lastUpdateId: nextOffset },
      }));
    }
    for (const m of messages) {
      const parsed = parseChannelSignal(m.text, m.chatTitle, 'bale');
      if (parsed) {
        await handleChannelSignal(parsed, true);
      }
    }
    if (messages.length > 0) {
      pushLog('info', `${messages.length} پیام جدید از بله بررسی شد.`);
    }
  }, [handleChannelSignal, pushLog]);

  // Analyze & update a single symbol's triple-timeframe snapshot
  const refreshSingleSymbol = useCallback(
    async (sym: string, ignoreCooldown = false) => {
      const curSettings = settingsRef.current;
      const curBrain = brainRef.current;
      const tf = curSettings.timeframe;
      const htf = getHigherTimeframe(tf);
      const macro = getMacroTimeframe(tf);

      const primary = await fetchCandles({
        symbol: sym,
        timeframe: tf,
        mode: curSettings.dataSourceMode,
        preferredExchange: curSettings.exchange,
        marketType: curSettings.marketType,
        limit: 220,
        ignoreCooldown,
      });

      if (!primary.source || primary.candles.length === 0) {
        return {
          symbol: sym,
          ok: false as const,
          errorFa: primary.errorFa ?? `قیمت زنده ${sym} دریافت نشد.`,
        };
      }

      const [htfRes, macroRes, fundingRate, orderBook] = await Promise.all([
        fetchCandles({
          symbol: sym,
          timeframe: htf,
          mode: curSettings.dataSourceMode,
          preferredExchange: curSettings.exchange,
          marketType: primary.marketTypeUsed,
          limit: 120,
        }).catch(() => null),
        macro !== htf
          ? fetchCandles({
              symbol: sym,
              timeframe: macro,
              mode: curSettings.dataSourceMode,
              preferredExchange: curSettings.exchange,
              marketType: primary.marketTypeUsed,
              limit: 100,
            }).catch(() => null)
          : Promise.resolve(null),
        primary.marketTypeUsed === 'futures' && primary.source !== 'simulated'
          ? fetchFundingRate(sym, primary.source)
          : Promise.resolve(undefined),
        primary.source !== 'simulated'
          ? fetchOrderBookSnapshot(sym, primary.source, primary.marketTypeUsed)
          : Promise.resolve(undefined),
      ]);

      const derivatives =
        primary.marketTypeUsed === 'futures' && primary.source !== 'simulated'
          ? await fetchDerivativesSnapshot(sym, primary.source, fundingRate)
          : undefined;

      const htfCandles = htfRes?.candles && htfRes.candles.length >= 50 ? htfRes.candles : undefined;
      const macroCandles =
        macro === htf
          ? htfCandles
          : macroRes?.candles && macroRes.candles.length >= 50
            ? macroRes.candles
            : htfCandles;

      const ticker = buildTickerFromCandles(
        sym,
        primary.candles,
        tf,
        primary.source,
        primary.marketTypeUsed,
        fundingRate
      );

      const btcCandles = candlesRef.current['BTCUSDT'];
      const breadth = computeMarketBreadth(candlesRef.current);
      const crossAsset = computeCrossAssetContext({
        symbol: sym,
        candles: primary.candles,
        btcCandles,
        breadthBullPct: breadth.breadthBullPct,
        dispersionPct: breadth.dispersionPct,
      });

      const analysis = analyzeMarket({
        symbol: sym,
        timeframe: tf,
        candles: primary.candles,
        htfCandles,
        macroCandles,
        source: primary.source,
        marketTypeUsed: primary.marketTypeUsed,
        fundingRate,
        orderBook,
        derivatives,
        crossAsset,
        brain: curBrain,
        minConfidence: curSettings.risk.minConfidence,
        minRiskReward: curSettings.risk.minRiskReward,
        minSignalGrade: curSettings.risk.minSignalGrade,
      });

      return {
        symbol: sym,
        ok: true as const,
        source: primary.source,
        marketTypeUsed: primary.marketTypeUsed,
        candles: primary.candles,
        htfCandles,
        macroCandles,
        fundingRate,
        orderBook,
        derivatives,
        ticker,
        analysis,
        lastBar: primary.candles[primary.candles.length - 1],
      };
    },
    []
  );

  // Full Market Scan + Open Signal SL/TP Evaluation + Self-Learning + Auto-Open
  const scanMarket = useCallback(
    async (opts?: { forceFresh?: boolean }) => {
      if (isScanningRef.current) return;
      isScanningRef.current = true;
      setIsScanning(true);
      if (opts?.forceFresh) clearExchangeCooldowns();

      try {
        const curSettings = settingsRef.current;
        const openSymbols = signalsRef.current.filter(isSignalOpen).map((s) => s.symbol);
        const allSymbols = Array.from(new Set([...curSettings.watchlist, ...openSymbols]));

        // Concurrency = 3 so mobile data / VPN doesn't drop TLS handshakes
        const results = await mapWithConcurrency(allSymbols, 3, (sym) =>
          refreshSingleSymbol(sym, Boolean(opts?.forceFresh))
        );

        const nextCandles: Record<string, Candle[]> = { ...candlesRef.current };
        const nextTickers: Record<string, TickerInfo> = {};
        const nextAnalyses: Record<string, AnalysisResult> = {};
        const nextErrors: Record<string, string> = {};
        const freshBars: Record<string, Candle> = {};
        let primaryOrigin: DataSourceOrigin | 'offline' =
          curSettings.dataSourceMode === 'simulated' ? 'simulated' : 'offline';

        for (const r of results) {
          if (!r) continue;
          if (!r.ok) {
            nextErrors[r.symbol] = r.errorFa;
            continue;
          }
          if (primaryOrigin === 'offline' || r.source === curSettings.exchange) {
            primaryOrigin = r.source;
          }
          nextCandles[r.symbol] = r.candles;
          if (r.htfCandles) htfCandlesRef.current[r.symbol] = r.htfCandles;
          if (r.macroCandles) macroCandlesRef.current[r.symbol] = r.macroCandles;
          nextTickers[r.symbol] = r.ticker;
          if (r.analysis) nextAnalyses[r.symbol] = r.analysis;
          freshBars[r.symbol] = r.lastBar;
        }

        // Re-run APEX cross-asset pass with full fresh batch (fresh BTCUSDT + full watchlist breadth)
        const freshBreadth = computeMarketBreadth(nextCandles);
        const freshBtc = nextCandles['BTCUSDT'];
        for (const r of results) {
          if (!r || !r.ok) continue;
          const xa = computeCrossAssetContext({
            symbol: r.symbol,
            candles: r.candles,
            btcCandles: freshBtc,
            breadthBullPct: freshBreadth.breadthBullPct,
            dispersionPct: freshBreadth.dispersionPct,
          });
          const refreshed = analyzeMarket({
            symbol: r.symbol,
            timeframe: curSettings.timeframe,
            candles: r.candles,
            htfCandles: r.htfCandles,
            macroCandles: r.macroCandles,
            source: r.source,
            marketTypeUsed: r.marketTypeUsed,
            fundingRate: r.fundingRate,
            orderBook: r.orderBook,
            derivatives: r.derivatives,
            crossAsset: xa,
            brain: brainRef.current,
            minConfidence: curSettings.risk.minConfidence,
            minRiskReward: curSettings.risk.minRiskReward,
            minSignalGrade: curSettings.risk.minSignalGrade,
          });
          if (refreshed) nextAnalyses[r.symbol] = refreshed;
        }

        setCandlesBySymbol(nextCandles);
        candlesRef.current = nextCandles;
        setTickers((prev) => ({ ...prev, ...nextTickers }));
        setAnalyses(nextAnalyses);
        setFetchErrors(nextErrors);
        setDataOrigin(primaryOrigin);
        setLastScanAt(Date.now());
        setCountdownSec(curSettings.scanIntervalSec);

        // Evaluate open signals against latest real candle high/low/close
        // CRITICAL: Only learn into Fort AI brain & stats from source === 'ai'!
        // External channel trades are tracked strictly separately in channelStats.
        let updatedBrain = brainRef.current;
        let brainChanged = false;
        const newlyClosedAi: TrackedSignal[] = [];
        const newlyClosedChannel: TrackedSignal[] = [];

        const evaluatedSignals = signalsRef.current.map((sig) => {
          if (!isSignalOpen(sig)) return sig;
          const bar = freshBars[sig.symbol];
          if (!bar) return sig;
          const step = evaluateSignalStep(sig, bar, curSettings.risk, Date.now());
          if (step.justActivated) {
            pushLog('info', `سفارش ${sig.symbol} در قیمت ${formatPrice(step.signal.fillPrice)} فعال شد.`);
          }
          if (step.justHitTp !== null && !step.justClosed) {
            pushLog(
              'success',
              `تارگت TP${step.justHitTp} ارز ${sig.symbol} خورد! ${
                step.signal.movedToBreakeven ? 'حد ضرر به نقطه ورود منتقل شد.' : ''
              }`
            );
            if (curSettings.alertsEnabled) {
              sendAlertNotification(
                `TP${step.justHitTp} خورد · ${sig.symbol}`,
                `سود فعلی: ${formatUsdt(step.signal.totalPnlUsdt, true)} (${formatR(step.signal.rMultiple)})`
              ).catch(() => {});
            }
          }
          if (
            step.justClosed &&
            !step.signal.learned &&
            (step.signal.status === 'WIN' || step.signal.status === 'LOSS')
          ) {
            if (step.signal.source === 'ai') {
              const learned = learnFromClosedSignal(updatedBrain, step.signal);
              updatedBrain = learned.brain;
              brainChanged = true;
              const finished: TrackedSignal = {
                ...step.signal,
                learned: true,
                lessonId: learned.lesson.id,
              };
              newlyClosedAi.push(finished);
              return finished;
            }
            // External channel signal: mark processed without touching AI brain!
            const finishedCh: TrackedSignal = { ...step.signal, learned: true };
            newlyClosedChannel.push(finishedCh);
            return finishedCh;
          }
          return step.signal;
        });

        if (signalsRef.current.length > 0) {
          setSignals(evaluatedSignals);
          signalsRef.current = evaluatedSignals;
        }

        // Evaluate counterfactual shadow setups (skipped / low-score candidates)
        const shadowRes = evaluateShadowSetups(updatedBrain, freshBars, Date.now());
        if (shadowRes.resolvedCount > 0 || shadowRes.brain !== updatedBrain) {
          updatedBrain = shadowRes.brain;
          brainChanged = true;
          if (shadowRes.resolvedCount > 0) {
            pushLog(
              'info',
              `پایش سایه: ${shadowRes.resolvedCount} سیگنال ردشده بسته شد (${shadowRes.missedWins} برد ازدست‌رفته / ${shadowRes.avoidedLosses} ضرر جلوگیری‌شده).`
            );
          }
        }

        if (newlyClosedChannel.length > 0) {
          for (const closedCh of newlyClosedChannel) {
            updateChannelRecordOnClose(closedCh);
            const isWin = closedCh.status === 'WIN';
            pushLog(
              isWin ? 'success' : 'warning',
              `نتیجه کانال «${closedCh.channelName ?? 'کانال'}» روی ${closedCh.symbol}: ${formatUsdt(closedCh.totalPnlUsdt, true)} (${formatR(closedCh.rMultiple)}) — در آمار AI محاسبه نشد.`
            );
          }
        }

        if (brainChanged) {
          setBrain(updatedBrain);
          brainRef.current = updatedBrain;
          for (const closed of newlyClosedAi) {
            const isWin = closed.status === 'WIN';
            pushLog(
              isWin ? 'success' : 'warning',
              `بسته‌شدن ${closed.symbol} (${isWin ? 'سود' : 'ضرر'}): ${formatUsdt(closed.totalPnlUsdt, true)} (${formatR(closed.rMultiple)}) · AI درس گرفت (نسل v${updatedBrain.generation})`
            );
            if (curSettings.alertsEnabled) {
              sendAlertNotification(
                `${isWin ? 'سود (WIN)' : 'ضرر (LOSS)'} · ${closed.symbol}`,
                `${formatUsdt(closed.totalPnlUsdt, true)} | ${formatR(closed.rMultiple)} — مغز AI آپدیت شد.`
              ).catch(() => {});
            }
          }
        }

        // Auto-execute new strong AI signals + optional low-score exploration in Demo + shadow queue
        const aiAllowed = shouldAutoOpenAi(curSettings);
        const isPaper = curSettings.executionMode === 'paper';
        const openAllDemo = isPaper && curSettings.risk.paperOpenAllSignals;
        const watchAnalyses = Object.values(nextAnalyses).filter((a) =>
          curSettings.watchlist.includes(a.symbol)
        );

        if (aiAllowed) {
          const strongSetups = watchAnalyses
            .filter((a) => a.side !== 'NEUTRAL')
            .sort((a, b) => b.confidence - a.confidence);

          for (const setup of strongSetups) {
            const openNow = signalsRef.current.filter((s) => isSignalOpen(s) && (isPaper ? s.source === 'ai' : true));
            if (!openAllDemo && openNow.length >= curSettings.risk.maxOpenTrades) break;
            if (openNow.some((s) => s.symbol === setup.symbol)) continue;
            await openSignalFromAnalysis(setup, undefined, true, setup.grade === 'C');
          }

          // Low-score exploration in Demo (0.5x risk) so user sees whether low-score setups also profit!
          if (isPaper && curSettings.risk.paperOpenLowScore) {
            const lowSetups = watchAnalyses
              .filter(
                (a) =>
                  a.side === 'NEUTRAL' &&
                  Math.abs(a.rawScore) >= 0.16 &&
                  a.riskRewardTP2 >= 1.2 &&
                  a.confidence >= 40
              )
              .sort((a, b) => Math.abs(b.rawScore) - Math.abs(a.rawScore));

            for (const setup of lowSetups) {
              const openAi = signalsRef.current.filter((s) => isSignalOpen(s) && s.source === 'ai');
              if (openAi.some((s) => s.symbol === setup.symbol)) continue;
              await openSignalFromAnalysis(setup, setup.candidateSide, true, true);
            }
          }
        }

        // Enqueue any remaining skipped directional setups into counterfactual shadow tracker
        let shadowBrain = brainRef.current;
        let shadowAdded = false;
        for (const a of watchAnalyses) {
          if (a.side !== 'NEUTRAL') continue;
          const alreadyOpenByAi = signalsRef.current.some(
            (s) => isSignalOpen(s) && s.source === 'ai' && s.symbol === a.symbol
          );
          if (alreadyOpenByAi) continue;
          const nextSh = enqueueShadowSetup(shadowBrain, a, Date.now());
          if (nextSh !== shadowBrain) {
            shadowBrain = nextSh;
            shadowAdded = true;
          }
        }
        if (shadowAdded) {
          setBrain(shadowBrain);
          brainRef.current = shadowBrain;
        }

        // Poll Telegram, Bale & pending Android notifications
        if (curSettings.telegram.enabled && curSettings.telegram.botToken.trim()) {
          await pollTelegramNow();
        }
        if (curSettings.bale.enabled && curSettings.bale.botToken.trim()) {
          await pollBaleNow();
        }
        if (curSettings.notificationListener.enabled) {
          const pending = await drainPendingSignalNotifications();
          for (const ev of pending) {
            await processIncomingNotification(ev);
          }
        }

        // Update Android persistent notification status
        if (curSettings.keepAliveEnabled) {
          const openCount = signalsRef.current.filter(isSignalOpen).length;
          const srcName = primaryOrigin === 'offline' ? 'آفلاین' : PROVIDER_LABEL[primaryOrigin];
          updateKeepAlive(
            'Fort AI فعال است',
            `${srcName} · ${curSettings.watchlist.length} ارز · ${openCount} باز · AI v${updatedBrain.generation}`
          ).catch(() => {});
        }
      } finally {
        isScanningRef.current = false;
        setIsScanning(false);
      }
    },
    [
      openSignalFromAnalysis,
      pollBaleNow,
      pollTelegramNow,
      processIncomingNotification,
      pushLog,
      refreshSingleSymbol,
      updateChannelRecordOnClose,
    ]
  );

  // Add a new coin with instant live exchange validation & exact price
  const handleAddCoinVerified = useCallback(
    async (rawInput: string): Promise<AddCoinOutcome> => {
      const normalized = normalizeUserSymbolInput(rawInput);
      if (!normalized || normalized.length < 5) {
        return { ok: false, messageFa: 'نام ارز نامعتبر است (مثلاً PEPE یا AVAXUSDT وارد کنید).' };
      }
      if (settingsRef.current.watchlist.includes(normalized)) {
        return { ok: false, messageFa: `${normalized} از قبل در لیست شما وجود دارد.` };
      }

      const cur = settingsRef.current;
      const lookup = await validateAndLookupSymbol({
        rawInput: normalized,
        mode: cur.dataSourceMode,
        preferredExchange: cur.exchange,
        marketType: cur.marketType,
      });

      if (!lookup.ok) {
        return { ok: false, messageFa: lookup.reasonFa };
      }

      // Immediately store verified ticker so UI reflects real price right away
      setTickers((prev) => ({
        ...prev,
        [lookup.symbol]: {
          symbol: lookup.symbol,
          price: lookup.price,
          change24hPct: lookup.change24hPct,
          high24h: lookup.price,
          low24h: lookup.price,
          volume24h: 0,
          source: lookup.source,
          marketTypeUsed: lookup.marketTypeUsed,
          updatedAt: Date.now(),
        },
      }));
      setFetchErrors((prev) => {
        const copy = { ...prev };
        delete copy[lookup.symbol];
        return copy;
      });

      setSettings((prev) => {
        if (prev.watchlist.includes(lookup.symbol)) return prev;
        const next = { ...prev, watchlist: [...prev.watchlist, lookup.symbol] };
        settingsRef.current = next;
        return next;
      });

      const mtLabel = lookup.marketTypeUsed === 'futures' ? 'فیوچرز' : 'اسپات';
      const msg = `${lookup.symbol} اضافه شد · $${formatPrice(lookup.price)} (${PROVIDER_LABEL[lookup.source]} ${mtLabel})`;
      pushLog('success', msg);
      showToast(msg, 'success');

      // Immediately fetch full 3-timeframe analysis for the new coin
      refreshSingleSymbol(lookup.symbol, true)
        .then(async (r) => {
          if (!r.ok) return;
          setCandlesBySymbol((prev) => ({ ...prev, [r.symbol]: r.candles }));
          candlesRef.current[r.symbol] = r.candles;
          setTickers((prev) => ({ ...prev, [r.symbol]: r.ticker }));
          if (r.analysis) {
            const analysis = r.analysis;
            setAnalyses((prev) => ({ ...prev, [r.symbol]: analysis }));
            // Auto-open in demo/live if autoExecuteAiSignals is on and setup is valid
            if (analysis.side !== 'NEUTRAL' && shouldAutoOpenAi(settingsRef.current)) {
              await openSignalFromAnalysis(analysis, undefined, true, analysis.grade === 'C');
            }
          }
        })
        .catch(() => {});

      return { ok: true, symbol: lookup.symbol, messageFa: msg };
    },
    [openSignalFromAnalysis, pushLog, refreshSingleSymbol, showToast]
  );

  // Hydrate persisted state once
  useEffect(() => {
    let active = true;
    loadPersistedState().then((data) => {
      if (!active) return;
      setSettings(data.settings);
      settingsRef.current = data.settings;
      setBrain(data.brain);
      brainRef.current = data.brain;
      setSignals(data.signals);
      signalsRef.current = data.signals;
      setChannelStats(data.channelStats);
      setCountdownSec(data.settings.scanIntervalSec);
      if (data.settings.watchlist.length > 0 && !data.settings.watchlist.includes('ETHUSDT')) {
        setSelectedSymbol(data.settings.watchlist[0]);
      }
      setHydrated(true);
      pushLog(
        'info',
        `Fort AI v1.3 APEX آماده شد · موتور اختصاصی ۱۶ فکتوره (نسل v${data.brain.generation})${
          shouldAutoOpenAi(data.settings) || shouldAutoOpenChannel(data.settings)
            ? ` · حالت ${data.settings.executionMode === 'paper' ? 'دمو' : 'زنده'} (${getActiveTradeSource(data.settings)})`
            : ''
        }`
      );
    });
    return () => {
      active = false;
    };
  }, [pushLog]);

  // Initial scan after hydration
  const didInitialScanRef = useRef(false);
  useEffect(() => {
    if (hydrated && !didInitialScanRef.current) {
      didInitialScanRef.current = true;
      scanMarket().catch(() => {});
    }
  }, [hydrated, scanMarket]);

  // Countdown & auto-scan timer
  useEffect(() => {
    if (!hydrated || !settings.autoScanEnabled) return;
    const timer = window.setInterval(() => {
      setCountdownSec((prev) => {
        if (prev <= 1) {
          scanMarket().catch(() => {});
          return settingsRef.current.scanIntervalSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hydrated, settings.autoScanEnabled, scanMarket]);

  // Fast 12-second active-coin price refresh when viewing the Analyzer tab
  useEffect(() => {
    if (!hydrated || activeTab !== 'analyzer') return;
    const timer = window.setInterval(() => {
      if (isScanningRef.current) return;
      refreshSingleSymbol(selectedSymbol, false)
        .then((r) => {
          if (!r.ok) return;
          setCandlesBySymbol((prev) => ({ ...prev, [r.symbol]: r.candles }));
          candlesRef.current[r.symbol] = r.candles;
          setTickers((prev) => ({ ...prev, [r.symbol]: r.ticker }));
          if (r.analysis) {
            const analysis = r.analysis;
            setAnalyses((prev) => ({ ...prev, [r.symbol]: analysis }));
          }
        })
        .catch(() => {});
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [hydrated, activeTab, selectedSymbol, refreshSingleSymbol]);

  // Native Android KeepAlive & Wake Lock
  useEffect(() => {
    if (!hydrated) return;
    if (settings.keepAliveEnabled) {
      startKeepAlive('Fort AI فعال است', `در حال پایش ${settings.watchlist.length} ارز دیجیتال...`).catch(() => {});
    } else {
      stopKeepAlive().catch(() => {});
    }
    setScreenWakeLock(settings.keepScreenOn).catch(() => {});
  }, [hydrated, settings.keepAliveEnabled, settings.keepScreenOn, settings.watchlist.length]);

  // Native Android NotificationListener config & subscription
  useEffect(() => {
    if (!hydrated) return;
    configureNativeSignalListener(
      settings.notificationListener.enabled,
      settings.notificationListener.allowedPackages,
      settings.notificationListener.channelKeywords
    ).catch(() => {});
    checkNotificationListenerPermission().then(setNotifPermissionGranted).catch(() => {});
  }, [hydrated, settings.notificationListener]);

  useEffect(() => {
    if (!hydrated) return;
    let unsub = () => {};
    subscribeSignalNotifications((ev) => {
      processIncomingNotification(ev).catch(() => {});
    }).then((fn) => {
      unsub = fn;
    });
    return () => unsub();
  }, [hydrated, processIncomingNotification]);

  // Online/offline listeners
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      clearExchangeCooldowns();
      pushLog('info', 'اتصال اینترنت برقرار شد؛ در حال همگام‌سازی بازار...');
      scanMarket({ forceFresh: true }).catch(() => {});
    };
    const onOffline = () => {
      setIsOnline(false);
      pushLog('warning', 'اتصال اینترنت قطع شد.');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [pushLog, scanMarket]);

  const handleCloseSignal = useCallback(
    (id: string) => {
      const target = signalsRef.current.find((s) => s.id === id);
      if (!target) return;
      const curPrice = tickers[target.symbol]?.price ?? target.currentPrice;
      const res = closeSignalManually(target, curPrice, settingsRef.current.risk);
      let finalSig = res.signal;

      if (res.justClosed && !finalSig.learned && (finalSig.status === 'WIN' || finalSig.status === 'LOSS')) {
        if (finalSig.source === 'ai') {
          const learned = learnFromClosedSignal(brainRef.current, finalSig);
          setBrain(learned.brain);
          brainRef.current = learned.brain;
          finalSig = { ...finalSig, learned: true, lessonId: learned.lesson.id };
          pushLog(
            finalSig.status === 'WIN' ? 'success' : 'warning',
            `بسته‌شدن دستی ${finalSig.symbol}: ${formatUsdt(finalSig.totalPnlUsdt, true)} (${formatR(finalSig.rMultiple)}) · AI یاد گرفت`
          );
        } else {
          finalSig = { ...finalSig, learned: true };
          updateChannelRecordOnClose(finalSig);
          pushLog(
            finalSig.status === 'WIN' ? 'success' : 'warning',
            `بسته‌شدن معامله کانال «${finalSig.channelName ?? 'کانال'}» (${finalSig.symbol}): ${formatUsdt(finalSig.totalPnlUsdt, true)} — جدا از آمار AI ثبت شد.`
          );
        }
      } else {
        pushLog('info', `سفارش ${finalSig.symbol} لغو شد.`);
      }

      setSignals((prev) => prev.map((s) => (s.id === id ? finalSig : s)));
      showToast(`معامله ${finalSig.symbol} بسته شد.`, 'info');
    },
    [pushLog, showToast, tickers, updateChannelRecordOnClose]
  );

  const handleRunBacktest = useCallback(
    async (applyLearning: boolean) => {
      setIsBacktesting(true);
      try {
        const curSettings = settingsRef.current;
        const tf = curSettings.timeframe;
        const htf = getHigherTimeframe(tf);
        const macro = getMacroTimeframe(tf);
        const targetSyms = curSettings.watchlist.slice(0, 6);
        const btCandles: Record<string, Candle[]> = {};
        const btHtf: Record<string, Candle[]> = {};
        const btMacro: Record<string, Candle[]> = {};

        await mapWithConcurrency(targetSyms, 3, async (sym) => {
          const c = await fetchCandles({
            symbol: sym,
            timeframe: tf,
            mode: curSettings.dataSourceMode,
            preferredExchange: curSettings.exchange,
            marketType: curSettings.marketType,
            limit: 260,
          });
          if (c.candles.length >= 90) {
            btCandles[sym] = c.candles;
            const h = await fetchCandles({
              symbol: sym,
              timeframe: htf,
              mode: curSettings.dataSourceMode,
              preferredExchange: curSettings.exchange,
              marketType: c.marketTypeUsed,
              limit: 160,
            }).catch(() => null);
            if (h?.candles.length) btHtf[sym] = h.candles;
            if (macro !== htf) {
              const m = await fetchCandles({
                symbol: sym,
                timeframe: macro,
                mode: curSettings.dataSourceMode,
                preferredExchange: curSettings.exchange,
                marketType: c.marketTypeUsed,
                limit: 120,
              }).catch(() => null);
              if (m?.candles.length) btMacro[sym] = m.candles;
            }
          }
        });

        if (Object.keys(btCandles).length === 0) {
          showToast('داده کندل برای بک‌تست در دسترس نبود (اتصال را بررسی کنید یا حالت شبیه‌سازی را بزنید).', 'error');
          return;
        }

        const { report, trainedBrain } = runWalkForwardBacktest({
          candlesBySymbol: btCandles,
          htfCandlesBySymbol: btHtf,
          macroCandlesBySymbol: btMacro,
          timeframe: tf,
          initialBrain: brainRef.current,
          risk: curSettings.risk,
          initialBalance: curSettings.paperInitialBalance,
          enableOnlineLearning: applyLearning,
          stepBars: 2,
        });

        setBacktestReport(report);
        if (applyLearning) {
          setBrain(trainedBrain);
          brainRef.current = trainedBrain;
          pushLog(
            'success',
            `بک‌تست و آموزش روی ${report.totalTrades} معامله تمام شد · نرخ برد ${report.winRatePct}% · مدل نسل v${trainedBrain.generation}`
          );
          showToast(`آموزش کامل شد! ${report.totalTrades} معامله بررسی و وزن‌ها اصلاح شد.`, 'success');
          scanMarket().catch(() => {});
        } else {
          pushLog(
            'info',
            `نتیجه بک‌تست: ${report.totalTrades} معامله · نرخ برد ${report.winRatePct}% · بازده ${report.totalReturnPct}%`
          );
        }
      } finally {
        setIsBacktesting(false);
      }
    },
    [pushLog, scanMarket, showToast]
  );

  const handleChangeTimeframe = useCallback(
    (tf: Timeframe) => {
      setSettings((prev) => {
        const next = { ...prev, timeframe: tf };
        settingsRef.current = next;
        return next;
      });
      setTimeout(() => {
        scanMarket().catch(() => {});
      }, 20);
    },
    [scanMarket]
  );

  const openCount = signals.filter(isSignalOpen).length;
  const originBadge =
    dataOrigin === 'offline'
      ? { label: 'بدون اتصال صرافی', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' }
      : dataOrigin === 'simulated'
        ? { label: 'شبیه‌سازی (تست)', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' }
        : {
            label: `زنده · ${PROVIDER_LABEL[dataOrigin]}`,
            cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
          };

  const navItems: Array<{ id: TabId; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
    { id: 'analyzer', label: 'تحلیل', icon: ChartIcon },
    { id: 'signals', label: 'سیگنال‌ها', icon: Activity, badge: openCount },
    { id: 'channels', label: 'کانال‌ها', icon: Radio },
    { id: 'brain', label: 'مغز AI', icon: Brain },
  ];

  return (
    <div className="min-h-dvh bg-[#070B12] text-slate-100">
      {/* Sticky Mobile App Header */}
      <header className="safe-pt sticky top-0 z-30 border-b border-slate-800/80 bg-[#070B12]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <img src="/icon.svg" alt="Fort AI" className="h-8 w-8 rounded-xl shadow-md shadow-teal-500/15" />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-black tracking-tight text-white">Fort AI</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[9px] font-extrabold ${
                    settings.executionMode === 'paper'
                      ? 'bg-sky-500/15 text-sky-300'
                      : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  {settings.executionMode === 'paper' ? 'دمو خودکار' : 'زنده API'}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[9px] text-slate-400">
                <Shield className="h-2.5 w-2.5 text-teal-400" />
                <span>موتور اختصاصی ۱۶ فکتوره APEX</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {!isOnline ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/15 px-2 py-1 text-[10px] font-semibold text-rose-300">
                <WifiOff className="h-3 w-3" />
                آفلاین
              </span>
            ) : (
              <button
                onClick={() => setActiveTab('settings')}
                className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${originBadge.cls}`}
              >
                {originBadge.label}
              </button>
            )}

            <button
              onClick={() => setActiveTab(activeTab === 'settings' ? 'dashboard' : 'settings')}
              aria-label="تنظیمات"
              className={`flex h-8 w-8 items-center justify-center rounded-xl border transition ${
                activeTab === 'settings'
                  ? 'border-teal-400 bg-teal-400/20 text-teal-300'
                  : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:text-white'
              }`}
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Honest Offline Banner — NEVER fakes exchange prices silently */}
      {hydrated && !isScanning && dataOrigin === 'offline' && settings.dataSourceMode !== 'simulated' && lastScanAt !== null && (
        <div className="mx-auto max-w-xl px-3.5 pt-2.5">
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[10px] text-rose-100">
            <div>
              قیمت زنده از صرافی‌ها (Toobit، Bybit، Binance، OKX، KuCoin، MEXC) دریافت نشد. برای جلوگیری از نمایش قیمت اشتباه، دیتای ساختگی نمایش داده نمی‌شود.
            </div>
            <div className="mt-2 flex gap-2">
              <button
                onClick={() => scanMarket({ forceFresh: true }).catch(() => {})}
                className="rounded-lg bg-rose-500 px-2.5 py-1 font-bold text-white"
              >
                تلاش مجدد
              </button>
              <button
                onClick={() => {
                  setSettings((prev) => {
                    const next = { ...prev, dataSourceMode: 'simulated' as const };
                    settingsRef.current = next;
                    return next;
                  });
                  setTimeout(() => scanMarket({ forceFresh: true }).catch(() => {}), 30);
                }}
                className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 font-bold text-amber-200"
              >
                فعال‌سازی حالت تست آفلاین (شبیه‌سازی)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-xl px-3.5 pb-24 pt-3.5">
        {activeTab === 'dashboard' && (
          <DashboardTab
            settings={settings}
            brain={brain}
            equityUsdt={equityUsdt}
            unrealizedPnlUsdt={unrealizedPnlUsdt}
            realizedPnlUsdt={realizedPnlUsdt}
            channelRealizedPnlUsdt={channelRealizedPnlUsdt}
            channelUnrealizedPnlUsdt={channelUnrealizedPnlUsdt}
            channelStats={channelStats}
            tickers={tickers}
            analyses={analyses}
            fetchErrors={fetchErrors}
            signals={signals}
            logs={logs}
            isScanning={isScanning}
            countdownSec={countdownSec}
            lastScanAt={lastScanAt}
            onScanNow={() => scanMarket({ forceFresh: true }).catch(() => {})}
            onToggleAutoScan={() =>
              setSettings((prev) => ({ ...prev, autoScanEnabled: !prev.autoScanEnabled }))
            }
            onSelectSymbol={(sym) => {
              setSelectedSymbol(sym);
              setActiveTab('analyzer');
            }}
            onOpenSignal={(a) => openSignalFromAnalysis(a).catch(() => {})}
            onAddCoinVerified={handleAddCoinVerified}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'analyzer' && (
          <AnalyzerTab
            symbol={selectedSymbol}
            watchlist={settings.watchlist}
            timeframe={settings.timeframe}
            candles={candlesBySymbol[selectedSymbol] ?? []}
            ticker={tickers[selectedSymbol]}
            analysis={analyses[selectedSymbol] ?? null}
            priceError={fetchErrors[selectedSymbol]}
            settings={settings}
            isScanning={isScanning}
            hasOpenPosition={signals.some((s) => isSignalOpen(s) && s.source === 'ai' && s.symbol === selectedSymbol)}
            onChangeSymbol={setSelectedSymbol}
            onChangeTimeframe={handleChangeTimeframe}
            onRefresh={() => scanMarket({ forceFresh: true }).catch(() => {})}
            onOpenTrade={(a, side) => openSignalFromAnalysis(a, side).catch(() => {})}
          />
        )}

        {activeTab === 'signals' && (
          <SignalsTab
            signals={signals}
            lessonsById={lessonsById}
            paperAutoAll={settings.executionMode === 'paper' && shouldAutoOpenAi(settings) && settings.risk.paperOpenAllSignals}
            onCloseSignal={handleCloseSignal}
            onClearHistory={() => {
              setSignals((prev) => prev.filter(isSignalOpen));
              showToast('تاریخچه معاملات بسته‌شده پاک شد (دانش AI حفظ گردید).', 'info');
            }}
            onSelectSymbol={(sym) => {
              setSelectedSymbol(sym);
              setActiveTab('analyzer');
            }}
          />
        )}

        {activeTab === 'channels' && (
          <ChannelsTab
            settings={settings}
            brain={brain}
            signals={signals}
            channelStats={channelStats}
            notifPermissionGranted={notifPermissionGranted}
            onRefreshNotifPermission={() => {
              checkNotificationListenerPermission().then(setNotifPermissionGranted).catch(() => {});
            }}
            onSyncPendingNotifications={async () => {
              const items = await drainPendingSignalNotifications();
              for (const ev of items) await processIncomingNotification(ev);
              showToast(items.length > 0 ? `${items.length} اعلان بررسی شد.` : 'اعلان جدیدی در صف نبود.', 'info');
            }}
            onUpdateSettings={setSettings}
            onVerifyChannelSignal={async (parsed) => {
              const { verification, marketPrice } = await verifyChannelWithAI(parsed);
              return { verification, marketPrice };
            }}
            onExecuteChannelSignal={(parsed) => handleChannelSignal(parsed, false)}
            onPollTelegramNow={pollTelegramNow}
            onPollBaleNow={pollBaleNow}
          />
        )}

        {activeTab === 'brain' && (
          <BrainTab
            brain={brain}
            backtestReport={backtestReport}
            isBacktesting={isBacktesting}
            onRunBacktest={(apply) => handleRunBacktest(apply).catch(() => {})}
            onResetBrain={() => {
              const fresh = createInitialBrain();
              setBrain(fresh);
              brainRef.current = fresh;
              pushLog('warning', 'مغز هوش مصنوعی به وزن‌های پایه بازنشانی شد.');
              showToast('وزن‌ها و درس‌های AI بازنشانی شد.', 'info');
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsTab
            settings={settings}
            onUpdateSettings={setSettings}
            onAddCoinVerified={handleAddCoinVerified}
            onForceRescan={() => setTimeout(() => scanMarket({ forceFresh: true }).catch(() => {}), 50)}
          />
        )}
      </main>

      {/* Toast Banner */}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 mx-auto max-w-md px-4">
          <div
            className={`rounded-2xl border px-4 py-2.5 text-center text-xs font-semibold shadow-2xl backdrop-blur-xl ${
              toast.tone === 'success'
                ? 'border-emerald-400/40 bg-emerald-950/95 text-emerald-100'
                : toast.tone === 'error'
                  ? 'border-rose-400/40 bg-rose-950/95 text-rose-100'
                  : 'border-slate-700 bg-slate-900/95 text-slate-100'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Fixed Android Bottom Navigation Bar */}
      <nav className="safe-pb fixed inset-x-0 bottom-0 z-40 border-t border-slate-800/90 bg-[#080D16]/95 backdrop-blur-xl">
        <div className="mx-auto grid max-w-xl grid-cols-5 px-1 pt-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center rounded-xl py-1.5 transition ${
                  active ? 'text-teal-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="relative">
                  <Icon className={`h-5 w-5 ${active ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="ltr-num absolute -left-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-teal-400 px-1 text-[9px] font-black text-slate-950">
                      {item.badge}
                    </span>
                  )}
                </div>
                <span className={`mt-0.5 text-[10px] ${active ? 'font-bold' : 'font-medium'}`}>
                  {item.label}
                </span>
                {active && <span className="mt-0.5 h-0.5 w-5 rounded-full bg-teal-400" />}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default App;
