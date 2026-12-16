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
import type {
  AIBrainState,
  ActivityLog,
  AnalysisResult,
  AppSettings,
  BacktestReport,
  Candle,
  ChannelStats,
  DataSourceOrigin,
  IncomingNotificationEvent,
  LearningLesson,
  ParsedChannelSignal,
  TickerInfo,
  Timeframe,
  TrackedSignal,
} from './types/trading';
import { analyzeMarket, getHigherTimeframe } from './engine/analyzer';
import { runWalkForwardBacktest } from './engine/backtester';
import { createInitialBrain, learnFromClosedSignal } from './engine/learner';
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
  createDefaultSettings,
  loadPersistedState,
  saveBrain,
  saveChannelStats,
  saveSettings,
  saveSignals,
} from './services/storage';
import { pollTelegramUpdates } from './services/telegram';
import { formatPrice, formatR, formatUsdt, generateId } from './utils/format';
import { AnalyzerTab } from './components/AnalyzerTab';
import { BrainTab } from './components/BrainTab';
import { ChannelsTab } from './components/ChannelsTab';
import { DashboardTab } from './components/DashboardTab';
import { SettingsTab } from './components/SettingsTab';
import { SignalsTab } from './components/SignalsTab';

type TabId = 'dashboard' | 'analyzer' | 'signals' | 'channels' | 'brain' | 'settings';

const SOURCE_BADGE: Record<DataSourceOrigin, { label: string; cls: string }> = {
  toobit: { label: 'زنده · Toobit', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  binance: { label: 'زنده · Binance', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  bybit: { label: 'زنده · Bybit', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  simulated: { label: 'دیتای شبیه‌سازی', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
};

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
  const [tickers, setTickers] = useState<Record<string, TickerInfo>>({});
  const [analyses, setAnalyses] = useState<Record<string, AnalysisResult>>({});
  const [dataOrigin, setDataOrigin] = useState<DataSourceOrigin>('simulated');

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
    setLogs((prev) => [{ id: generateId('log'), timestamp: Date.now(), level, messageFa }, ...prev].slice(0, 60));
  }, []);

  const showToast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = generateId('t');
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 3600);
  }, []);

  // Computed portfolio metrics
  const { realizedPnlUsdt, unrealizedPnlUsdt, equityUsdt, dailyLossPct } = useMemo(() => {
    let realized = 0;
    let unrealized = 0;
    let dailyPnl = 0;
    const dayAgo = Date.now() - 24 * 3600 * 1000;

    for (const s of signals) {
      if (s.executionMode !== 'paper') continue;
      if (isSignalOpen(s)) {
        realized += s.realizedPnlUsdt;
        unrealized += s.unrealizedPnlUsdt;
      } else if (s.status === 'WIN' || s.status === 'LOSS') {
        realized += s.totalPnlUsdt;
        if ((s.closedAt ?? s.createdAt) >= dayAgo) dailyPnl += s.totalPnlUsdt;
      }
    }
    const equity = Math.max(0, settings.paperInitialBalance + realized + unrealized);
    const lossPct =
      dailyPnl < 0 && settings.paperInitialBalance > 0
        ? (Math.abs(dailyPnl) / settings.paperInitialBalance) * 100
        : 0;
    return {
      realizedPnlUsdt: realized,
      unrealizedPnlUsdt: unrealized,
      equityUsdt: equity,
      dailyLossPct: lossPct,
    };
  }, [signals, settings.paperInitialBalance]);

  const equityRef = useRef(equityUsdt);
  const dailyLossRef = useRef(dailyLossPct);
  useEffect(() => {
    equityRef.current = equityUsdt;
    dailyLossRef.current = dailyLossPct;
  }, [equityUsdt, dailyLossPct]);

  const lessonsById = useMemo(() => {
    const map: Record<string, LearningLesson> = {};
    for (const l of brain.lessons) map[l.id] = l;
    return map;
  }, [brain.lessons]);

  const updateChannelRecordOnClose = useCallback((sig: TrackedSignal) => {
    if (!sig.channelName || sig.source === 'ai') return;
    if (sig.status !== 'WIN' && sig.status !== 'LOSS') return;
    const chName = sig.channelName;
    setChannelStats((prev) => {
      const cur: ChannelStats = prev[chName] ?? {
        name: chName,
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
        [chName]: {
          ...cur,
          total: cur.total + 1,
          wins: cur.wins + (sig.status === 'WIN' ? 1 : 0),
          losses: cur.losses + (sig.status === 'LOSS' ? 1 : 0),
          totalR: Number((cur.totalR + sig.rMultiple).toFixed(2)),
          totalPnlUsdt: Number((cur.totalPnlUsdt + sig.totalPnlUsdt).toFixed(2)),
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
    async (analysis: AnalysisResult, sideOverride?: 'LONG' | 'SHORT', isAuto = false) => {
      const curSettings = settingsRef.current;
      const curSignals = signalsRef.current;
      const openList = curSignals.filter(isSignalOpen);
      const side: 'LONG' | 'SHORT' =
        sideOverride ?? (analysis.side === 'NEUTRAL' ? (analysis.rawScore >= 0 ? 'LONG' : 'SHORT') : analysis.side);

      if (openList.some((s) => s.symbol === analysis.symbol)) {
        if (!isAuto) showToast(`روی ${analysis.symbol} یک معامله فعال وجود دارد.`, 'error');
        return;
      }

      const gate = validatePreTradeSafety({
        side,
        entry: analysis.entry,
        stopLoss: analysis.stopLoss,
        takeProfits: analysis.takeProfits,
        openCount: openList.length,
        dailyLossPct: dailyLossRef.current,
        risk: curSettings.risk,
        marketType: curSettings.marketType,
        isLive: curSettings.executionMode === 'live',
      });
      if (!gate.allowed) {
        if (!isAuto) showToast(gate.reasonFa ?? 'شرایط مدیریت ریسک برقرار نیست', 'error');
        pushLog('warning', `${analysis.symbol}: ${gate.reasonFa}`);
        return;
      }

      const candidate = createSignalFromAnalysis({
        analysis,
        sideOverride: side,
        balanceUsdt: Math.max(equityRef.current, 100),
        risk: curSettings.risk,
        executionMode: curSettings.executionMode,
      });

      if (curSettings.executionMode === 'live') {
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

      const msg = `${isAuto ? 'ورود خودکار ' : ''}${candidate.symbol} (${candidate.side}) در ${formatPrice(candidate.entry)} · SL: ${formatPrice(candidate.initialStopLoss)} · TP1: ${formatPrice(candidate.takeProfits[0])}`;
      pushLog('success', msg);
      if (!isAuto) showToast(`سیگنال ${candidate.symbol} باز شد و در حال پایش SL/TP است.`, 'success');
      if (curSettings.alertsEnabled) {
        sendAlertNotification(`سیگنال جدید: ${candidate.symbol} ${candidate.side}`, msg).catch(() => {});
      }
    },
    [pushLog, showToast]
  );

  // Verify a parsed channel signal with Fort AI
  const verifyChannelWithAI = useCallback(async (parsed: ParsedChannelSignal) => {
    const curSettings = settingsRef.current;
    const htf = getHigherTimeframe(curSettings.timeframe);
    let candles = candlesRef.current[parsed.symbol];
    let source: DataSourceOrigin = 'simulated';
    if (!candles || candles.length < 60) {
      const fetched = await fetchCandles({
        symbol: parsed.symbol,
        timeframe: curSettings.timeframe,
        mode: curSettings.dataSourceMode,
      });
      candles = fetched.candles;
      source = fetched.source;
    }
    const htfFetched =
      htf !== curSettings.timeframe
        ? await fetchCandles({
            symbol: parsed.symbol,
            timeframe: htf,
            mode: curSettings.dataSourceMode,
            limit: 120,
          }).catch(() => null)
        : null;

    const analysis = analyzeMarket({
      symbol: parsed.symbol,
      timeframe: curSettings.timeframe,
      candles,
      htfCandles: htfFetched?.candles,
      source,
      brain: brainRef.current,
      minConfidence: curSettings.risk.minConfidence,
      minRiskReward: curSettings.risk.minRiskReward,
    });
    const marketPrice = candles[candles.length - 1]?.close ?? parsed.entry ?? 0;
    const verification = verifyChannelSignal(parsed, analysis, marketPrice);
    return { verification, analysis, marketPrice };
  }, []);

  // Open channel signal (manual or from Telegram/Notification listener)
  const handleChannelSignal = useCallback(
    async (parsed: ParsedChannelSignal, autoMode: boolean) => {
      const curSettings = settingsRef.current;
      const { verification, analysis, marketPrice } = await verifyChannelWithAI(parsed);
      if (marketPrice <= 0) return;

      const approved =
        verification.verdict !== 'REJECT' && verification.score >= curSettings.risk.minChannelAiScore;
      recordChannelDecision(parsed.channelName, approved);

      if (autoMode && (!curSettings.risk.autoExecuteChannelSignals || !approved)) {
        pushLog(
          'warning',
          `سیگنال کانال «${parsed.channelName}» (${parsed.symbol} ${parsed.side}) امتیاز AI=${verification.score} گرفت — ${verification.verdictLabelFa}`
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
      if (openList.some((s) => s.symbol === parsed.symbol)) {
        if (!autoMode) showToast(`معامله باز روی ${parsed.symbol} از قبل فعال است.`, 'error');
        return;
      }

      const candidate = createSignalFromChannel({
        parsed,
        marketPrice,
        timeframe: curSettings.timeframe,
        analysis,
        verification,
        balanceUsdt: Math.max(equityRef.current, 100),
        risk: curSettings.risk,
        executionMode: curSettings.executionMode,
      });

      const gate = validatePreTradeSafety({
        side: candidate.side,
        entry: candidate.entry,
        stopLoss: candidate.initialStopLoss,
        takeProfits: candidate.takeProfits,
        openCount: openList.length,
        dailyLossPct: dailyLossRef.current,
        risk: curSettings.risk,
        marketType: curSettings.marketType,
        isLive: curSettings.executionMode === 'live',
      });
      if (!gate.allowed) {
        if (!autoMode) showToast(gate.reasonFa ?? 'محدودیت مدیریت ریسک', 'error');
        pushLog('warning', `کانال ${parsed.channelName}: ${gate.reasonFa}`);
        return;
      }

      if (curSettings.executionMode === 'live') {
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
        const lower = `${ev.title ?? ''} ${ev.subText ?? ''} ${ev.text ?? ''}`.toLowerCase();
        const hit = cfg.channelKeywords.some((kw) => lower.includes(kw.toLowerCase()));
        if (!hit) return;
      }

      const dedupKey = `${ev.packageName}:${ev.title}:${ev.text.slice(0, 80)}`;
      if (seenNotifKeysRef.current.has(dedupKey)) return;
      seenNotifKeysRef.current.add(dedupKey);
      if (seenNotifKeysRef.current.size > 200) {
        const first = seenNotifKeysRef.current.values().next().value;
        if (first) seenNotifKeysRef.current.delete(first);
      }

      const parsed = parseChannelSignal(combined, ev.title || 'اعلان اندروید', 'notification');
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

  // Full Market Scan + Open Signal SL/TP Evaluation + Self-Learning
  const scanMarket = useCallback(async () => {
    if (isScanningRef.current) return;
    isScanningRef.current = true;
    setIsScanning(true);

    try {
      const curSettings = settingsRef.current;
      const curBrain = brainRef.current;
      const tf = curSettings.timeframe;
      const htf = getHigherTimeframe(tf);

      // Include any symbols from open signals even if removed from watchlist
      const openSymbols = signalsRef.current.filter(isSignalOpen).map((s) => s.symbol);
      const allSymbols = Array.from(new Set([...curSettings.watchlist, ...openSymbols]));

      const nextCandles: Record<string, Candle[]> = { ...candlesRef.current };
      const nextHtf: Record<string, Candle[]> = { ...htfCandlesRef.current };
      const nextTickers: Record<string, TickerInfo> = {};
      const nextAnalyses: Record<string, AnalysisResult> = {};
      let primaryOrigin: DataSourceOrigin = 'simulated';
      const freshBars: Record<string, Candle> = {};

      await Promise.all(
        allSymbols.map(async (sym) => {
          const primary = await fetchCandles({
            symbol: sym,
            timeframe: tf,
            mode: curSettings.dataSourceMode,
            limit: 220,
          });
          if (primary.source !== 'simulated') primaryOrigin = primary.source;
          nextCandles[sym] = primary.candles;

          let htfData = primary.candles;
          if (htf !== tf) {
            const h = await fetchCandles({
              symbol: sym,
              timeframe: htf,
              mode: curSettings.dataSourceMode,
              limit: 120,
            });
            htfData = h.candles;
            nextHtf[sym] = h.candles;
          }

          if (primary.candles.length > 0) {
            freshBars[sym] = primary.candles[primary.candles.length - 1];
            nextTickers[sym] = buildTickerFromCandles(sym, primary.candles, tf, primary.source);
          }

          const res = analyzeMarket({
            symbol: sym,
            timeframe: tf,
            candles: primary.candles,
            htfCandles: htfData,
            source: primary.source,
            brain: curBrain,
            minConfidence: curSettings.risk.minConfidence,
            minRiskReward: curSettings.risk.minRiskReward,
          });
          if (res) nextAnalyses[sym] = res;
        })
      );

      setCandlesBySymbol(nextCandles);
      candlesRef.current = nextCandles;
      htfCandlesRef.current = nextHtf;
      setTickers(nextTickers);
      setAnalyses(nextAnalyses);
      setDataOrigin(primaryOrigin);
      setLastScanAt(Date.now());
      setCountdownSec(curSettings.scanIntervalSec);

      // Evaluate open signals against latest candle high/low/close
      let updatedBrain = brainRef.current;
      let brainChanged = false;
      const newlyClosed: TrackedSignal[] = [];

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
        if (step.justClosed && !step.signal.learned && (step.signal.status === 'WIN' || step.signal.status === 'LOSS')) {
          const learned = learnFromClosedSignal(updatedBrain, step.signal);
          updatedBrain = learned.brain;
          brainChanged = true;
          const finished: TrackedSignal = {
            ...step.signal,
            learned: true,
            lessonId: learned.lesson.id,
          };
          newlyClosed.push(finished);
          return finished;
        }
        return step.signal;
      });

      if (signalsRef.current.length > 0) {
        setSignals(evaluatedSignals);
        signalsRef.current = evaluatedSignals;
      }

      if (brainChanged) {
        setBrain(updatedBrain);
        brainRef.current = updatedBrain;
        for (const closed of newlyClosed) {
          updateChannelRecordOnClose(closed);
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

      // Auto-execute new strong AI signals if enabled
      if (curSettings.risk.autoExecuteAiSignals) {
        const strongSetups = Object.values(nextAnalyses)
          .filter((a) => a.side !== 'NEUTRAL' && curSettings.watchlist.includes(a.symbol))
          .sort((a, b) => b.confidence - a.confidence);
        for (const setup of strongSetups) {
          const openNow = signalsRef.current.filter(isSignalOpen);
          if (openNow.length >= curSettings.risk.maxOpenTrades) break;
          if (openNow.some((s) => s.symbol === setup.symbol)) continue;
          await openSignalFromAnalysis(setup, undefined, true);
        }
      }

      // Poll Telegram & pending Android notifications
      if (curSettings.telegram.enabled && curSettings.telegram.botToken.trim()) {
        await pollTelegramNow();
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
        updateKeepAlive(
          'Fort AI فعال است',
          `پایش ${curSettings.watchlist.length} ارز · ${openCount} معامله باز · AI v${updatedBrain.generation}`
        ).catch(() => {});
      }
    } finally {
      isScanningRef.current = false;
      setIsScanning(false);
    }
  }, [
    openSignalFromAnalysis,
    pollTelegramNow,
    processIncomingNotification,
    pushLog,
    updateChannelRecordOnClose,
  ]);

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
      pushLog('info', `Fort AI آماده شد · مدل خودآموز نسل v${data.brain.generation}`);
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
      scanMarket().catch(() => {});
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
        const learned = learnFromClosedSignal(brainRef.current, finalSig);
        setBrain(learned.brain);
        brainRef.current = learned.brain;
        finalSig = { ...finalSig, learned: true, lessonId: learned.lesson.id };
        updateChannelRecordOnClose(finalSig);
        pushLog(
          finalSig.status === 'WIN' ? 'success' : 'warning',
          `بسته‌شدن دستی ${finalSig.symbol}: ${formatUsdt(finalSig.totalPnlUsdt, true)} (${formatR(finalSig.rMultiple)}) · AI یاد گرفت`
        );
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
        const targetSyms = curSettings.watchlist.slice(0, 6);
        const btCandles: Record<string, Candle[]> = {};
        const btHtf: Record<string, Candle[]> = {};

        await Promise.all(
          targetSyms.map(async (sym) => {
            const c = await fetchCandles({
              symbol: sym,
              timeframe: tf,
              mode: curSettings.dataSourceMode,
              limit: 260,
            });
            btCandles[sym] = c.candles;
            if (htf !== tf) {
              const h = await fetchCandles({
                symbol: sym,
                timeframe: htf,
                mode: curSettings.dataSourceMode,
                limit: 160,
              });
              btHtf[sym] = h.candles;
            }
          })
        );

        const { report, trainedBrain } = runWalkForwardBacktest({
          candlesBySymbol: btCandles,
          htfCandlesBySymbol: btHtf,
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
  const originBadge = SOURCE_BADGE[dataOrigin];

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
                  {settings.executionMode === 'paper' ? 'دمو' : 'زنده API'}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[9px] text-slate-400">
                <Shield className="h-2.5 w-2.5 text-teal-400" />
                <span>تحلیلگر خودآموز کریپتو</span>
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

      {/* Transparent Simulated Data Notice when offline/blocked */}
      {dataOrigin === 'simulated' && settings.dataSourceMode !== 'simulated' && (
        <div className="mx-auto max-w-xl px-3.5 pt-2.5">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-[10px] text-amber-200">
            <span>
              دسترسی مستقیم به سرور صرافی‌ها در این مرورگر برقرار نشد؛ کندل‌ها به صورت <strong>شبیه‌سازی (Demo)</strong> نمایش داده می‌شوند. روی گوشی اندروید (APK) قیمت زنده دریافت می‌شود.
            </span>
            <button
              onClick={() => {
                clearExchangeCooldowns();
                scanMarket().catch(() => {});
              }}
              className="shrink-0 rounded-lg bg-amber-400/20 px-2 py-1 font-bold text-amber-100"
            >
              تلاش مجدد
            </button>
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
            realizedPnlUsdt={realizedPnlUsdt}
            unrealizedPnlUsdt={unrealizedPnlUsdt}
            tickers={tickers}
            analyses={analyses}
            signals={signals}
            logs={logs}
            isScanning={isScanning}
            countdownSec={countdownSec}
            lastScanAt={lastScanAt}
            onScanNow={() => scanMarket().catch(() => {})}
            onToggleAutoScan={() =>
              setSettings((prev) => ({ ...prev, autoScanEnabled: !prev.autoScanEnabled }))
            }
            onSelectSymbol={(sym) => {
              setSelectedSymbol(sym);
              setActiveTab('analyzer');
            }}
            onOpenSignal={(a) => openSignalFromAnalysis(a).catch(() => {})}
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
            settings={settings}
            isScanning={isScanning}
            hasOpenPosition={signals.some((s) => isSignalOpen(s) && s.symbol === selectedSymbol)}
            onChangeSymbol={setSelectedSymbol}
            onChangeTimeframe={handleChangeTimeframe}
            onRefresh={() => scanMarket().catch(() => {})}
            onOpenTrade={(a, side) => openSignalFromAnalysis(a, side).catch(() => {})}
          />
        )}

        {activeTab === 'signals' && (
          <SignalsTab
            signals={signals}
            lessonsById={lessonsById}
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
            onForceRescan={() => setTimeout(() => scanMarket().catch(() => {}), 50)}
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
