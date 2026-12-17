import { useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Brain,
  ChevronLeft,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  COIN_NAME_FA,
  PROVIDER_LABEL,
  type AIBrainState,
  type ActivityLog,
  type AnalysisResult,
  type AppSettings,
  type ChannelStats,
  type SignalGrade,
  type TickerInfo,
  type TrackedSignal,
} from '../types/trading';
import { getBrainSummary } from '../engine/learner';
import { isSignalOpen } from '../engine/tracker';
import {
  formatClock,
  formatPct,
  formatPrice,
  formatR,
  formatUsdt,
  shortSymbol,
} from '../utils/format';
import type { AddCoinOutcome } from '../App';

interface DashboardTabProps {
  settings: AppSettings;
  brain: AIBrainState;
  equityUsdt: number;
  realizedPnlUsdt: number;
  unrealizedPnlUsdt: number;
  channelRealizedPnlUsdt: number;
  channelUnrealizedPnlUsdt: number;
  channelStats: Record<string, ChannelStats>;
  tickers: Record<string, TickerInfo>;
  analyses: Record<string, AnalysisResult>;
  fetchErrors: Record<string, string>;
  signals: TrackedSignal[];
  logs: ActivityLog[];
  isScanning: boolean;
  countdownSec: number;
  lastScanAt: number | null;
  onScanNow: () => void;
  onToggleAutoScan: () => void;
  onSelectSymbol: (symbol: string) => void;
  onOpenSignal: (analysis: AnalysisResult) => void;
  onAddCoinVerified: (rawInput: string) => Promise<AddCoinOutcome>;
  onNavigate: (tab: 'dashboard' | 'analyzer' | 'signals' | 'channels' | 'brain' | 'settings') => void;
}

const GRADE_STYLE: Record<SignalGrade, string> = {
  'A+': 'bg-teal-400/20 text-teal-200 ring-1 ring-teal-400/40',
  A: 'bg-emerald-500/20 text-emerald-300',
  B: 'bg-sky-500/20 text-sky-300',
  C: 'bg-slate-800 text-slate-400',
};

export function DashboardTab({
  settings,
  brain,
  equityUsdt,
  realizedPnlUsdt,
  unrealizedPnlUsdt,
  channelRealizedPnlUsdt,
  channelUnrealizedPnlUsdt,
  channelStats,
  tickers,
  analyses,
  fetchErrors,
  signals,
  logs,
  isScanning,
  countdownSec,
  lastScanAt,
  onScanNow,
  onToggleAutoScan,
  onSelectSymbol,
  onOpenSignal,
  onAddCoinVerified,
  onNavigate,
}: DashboardTabProps) {
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [coinInput, setCoinInput] = useState('');
  const [addingCoin, setAddingCoin] = useState(false);
  const [addFeedback, setAddFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const summary = getBrainSummary(brain);
  const openSignals = signals.filter(isSignalOpen);
  const aiOpenCount = openSignals.filter((s) => s.source === 'ai').length;
  const chOpenCount = openSignals.filter((s) => s.source !== 'ai').length;
  const totalPnl = realizedPnlUsdt + unrealizedPnlUsdt;
  const totalPnlPct =
    settings.paperInitialBalance > 0 ? (totalPnl / settings.paperInitialBalance) * 100 : 0;

  // Aggregate channel totals strictly separated from Fort AI
  const chList = Object.values(channelStats);
  const chWins = chList.reduce((a, c) => a + c.wins, 0);
  const chLosses = chList.reduce((a, c) => a + c.losses, 0);
  const chDecided = chWins + chLosses;
  const chWinRate = chDecided > 0 ? (chWins / chDecided) * 100 : 0;
  const chTotalR = chList.reduce((a, c) => a + c.totalR, 0);
  const chGrossP = chList.reduce((a, c) => a + (c.grossProfitUsdt ?? Math.max(0, c.totalPnlUsdt)), 0);
  const chGrossL = chList.reduce((a, c) => a + (c.grossLossUsdt ?? Math.max(0, -c.totalPnlUsdt)), 0);
  const chPf = chGrossL > 0 ? chGrossP / chGrossL : chGrossP > 0 ? 9.99 : 0;
  const chTotalPnl = channelRealizedPnlUsdt + channelUnrealizedPnlUsdt;

  const activeSource =
    settings.executionMode === 'paper' ? settings.paperTradeSource : settings.liveTradeSource;
  const sourceBadgeFa =
    activeSource === 'both'
      ? 'منبع: AI + کانال‌ها'
      : activeSource === 'ai_only'
        ? 'منبع: فقط AI'
        : activeSource === 'channel_only'
          ? 'منبع: فقط کانال‌ها'
          : 'منبع: دستی (خاموش)';

  const isDemoAutoAll =
    settings.executionMode === 'paper' &&
    settings.risk.autoExecuteAiSignals &&
    settings.risk.paperOpenAllSignals;

  const rankedAnalyses = Object.values(analyses).sort((a, b) => {
    const aActive = a.side !== 'NEUTRAL' ? 1 : 0;
    const bActive = b.side !== 'NEUTRAL' ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    return b.confidence - a.confidence;
  });

  const activeSetups = rankedAnalyses.filter((a) => a.side !== 'NEUTRAL');

  const handleQuickAdd = async () => {
    if (!coinInput.trim() || addingCoin) return;
    setAddingCoin(true);
    setAddFeedback(null);
    try {
      const res = await onAddCoinVerified(coinInput);
      setAddFeedback({ ok: res.ok, msg: res.messageFa });
      if (res.ok) setCoinInput('');
    } finally {
      setAddingCoin(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Portfolio & AI Status Hero Card */}
      <section className="glass-card relative overflow-hidden rounded-2xl p-4">
        <div className="pointer-events-none absolute -left-16 -top-16 h-44 w-44 rounded-full bg-teal-500/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -right-12 h-40 w-40 rounded-full bg-violet-500/10 blur-3xl" />

        <div className="relative flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
              <span>
                {settings.executionMode === 'paper'
                  ? 'حساب دمو خالص Fort AI (جدا از کانال‌ها)'
                  : `حساب واقعی (${settings.exchange.toUpperCase()})`}
              </span>
              <span className="rounded-full bg-slate-800/90 px-2 py-0.5 text-[10px] text-teal-300">
                تایم {settings.timeframe}
              </span>
              <span className="rounded-full bg-slate-800/90 px-2 py-0.5 text-[10px] text-sky-300">
                حداقل گرید {settings.risk.minSignalGrade}
              </span>
            </div>
            <div className="ltr-num mt-1.5 text-3xl font-extrabold tracking-tight text-white">
              {formatUsdt(equityUsdt)}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`ltr-num inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-semibold ${
                  totalPnl >= 0
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {totalPnl >= 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                {formatUsdt(totalPnl, true)} ({formatPct(totalPnlPct)})
              </span>
              <span className="text-[11px] text-slate-400">
                شناور:{' '}
                <span className={`ltr-num font-medium ${unrealizedPnlUsdt >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {formatUsdt(unrealizedPnlUsdt, true)}
                </span>
              </span>
            </div>
          </div>

          <button
            onClick={() => onNavigate('brain')}
            className="flex flex-col items-center rounded-xl border border-violet-500/25 bg-violet-500/10 px-3 py-2 text-center transition active:scale-95"
          >
            <Brain className="h-5 w-5 text-violet-300" />
            <span className="mt-1 text-[10px] font-semibold text-violet-200">نسل AI</span>
            <span className="ltr-num text-xs font-bold text-white">v{brain.generation}</span>
          </button>
        </div>

        {/* 4 KPI tiles */}
        <div className="relative mt-4 grid grid-cols-4 gap-2 border-t border-slate-800/80 pt-3">
          <div className="rounded-xl bg-slate-900/70 p-2 text-center">
            <div className="text-[10px] text-slate-400">نرخ برد</div>
            <div className="ltr-num mt-0.5 text-sm font-bold text-emerald-300">
              {summary.decided > 0 ? `${summary.winRatePct.toFixed(0)}%` : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-slate-900/70 p-2 text-center">
            <div className="text-[10px] text-slate-400">پرافیت‌فکتور</div>
            <div className="ltr-num mt-0.5 text-sm font-bold text-sky-300">
              {summary.decided > 0 ? summary.profitFactor.toFixed(2) : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-slate-900/70 p-2 text-center">
            <div className="text-[10px] text-slate-400">مجموع R</div>
            <div
              className={`ltr-num mt-0.5 text-sm font-bold ${
                brain.totalR >= 0 ? 'text-teal-300' : 'text-rose-300'
              }`}
            >
              {brain.totalLearned > 0 ? formatR(brain.totalR) : '0.0R'}
            </div>
          </div>
          <button
            onClick={() => onNavigate('signals')}
            className="rounded-xl bg-slate-900/70 p-2 text-center transition hover:bg-slate-800/80"
          >
            <div className="text-[10px] text-slate-400">سیگنال باز</div>
            <div className="ltr-num mt-0.5 text-sm font-bold text-amber-300">{openSignals.length}</div>
          </button>
        </div>
      </section>

      {/* Head-to-Head Comparison: Fort AI vs External Channels (strictly separated) */}
      <section className="glass-card rounded-2xl border border-slate-800/90 p-3.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="text-[11px] font-extrabold text-white">مقایسه زنده: Fort AI در برابر کانال‌ها</div>
          <button
            onClick={() => onNavigate('channels')}
            className="text-[10px] font-semibold text-teal-300 hover:underline"
          >
            جدول کانال‌ها ←
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="rounded-xl border border-teal-500/25 bg-teal-500/10 p-2.5">
            <div className="text-[10px] font-bold text-teal-200">ربات Fort AI</div>
            <div className={`ltr-num mt-0.5 text-sm font-black ${totalPnl >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
              {formatUsdt(totalPnl, true)}
            </div>
            <div className="ltr-num mt-1 text-[10px] text-slate-300">
              {formatR(brain.totalR)} · {summary.decided > 0 ? `${summary.winRatePct.toFixed(0)}% برد` : 'بدون بسته'}
            </div>
            <div className="ltr-num text-[9px] text-slate-400">
              PF {summary.decided > 0 ? summary.profitFactor.toFixed(2) : '—'} · باز: {aiOpenCount}
            </div>
          </div>
          <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-2.5">
            <div className="text-[10px] font-bold text-violet-200">کانال‌ها (بله/تلگرام)</div>
            <div className={`ltr-num mt-0.5 text-sm font-black ${chTotalPnl >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
              {formatUsdt(chTotalPnl, true)}
            </div>
            <div className="ltr-num mt-1 text-[10px] text-slate-300">
              {formatR(chTotalR)} · {chDecided > 0 ? `${chWinRate.toFixed(0)}% برد` : 'بدون بسته'}
            </div>
            <div className="ltr-num text-[9px] text-slate-400">
              PF {chDecided > 0 ? chPf.toFixed(2) : '—'} · باز: {chOpenCount}
            </div>
          </div>
        </div>
        {summary.decided > 0 && chDecided > 0 && (
          <div className="mt-2 rounded-lg bg-slate-900/80 px-2.5 py-1 text-center text-[10px] font-bold text-slate-200">
            {brain.totalR > chTotalR
              ? `🏆 Fort AI فعلاً ${formatR(brain.totalR - chTotalR)} جلوتر از میانگین کانال‌هاست`
              : brain.totalR < chTotalR
                ? `📡 کانال‌ها فعلاً ${formatR(chTotalR - brain.totalR)} جلوتر از Fort AI هستند`
                : '⚖️ برآیند R ربات و کانال‌ها فعلاً برابر است'}
          </div>
        )}
      </section>

      {/* Auto-Scanner Control Strip */}
      <section className="glass-elevated flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            {settings.autoScanEnabled && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                isScanning ? 'bg-amber-400' : settings.autoScanEnabled ? 'bg-teal-400' : 'bg-slate-500'
              }`}
            />
          </span>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-100">
              {isScanning
                ? `در حال تحلیل ۱۶ فکتوره APEX روی ${settings.watchlist.length} ارز...`
                : settings.autoScanEnabled
                  ? `اسکن خودکار فعال · بعدی تا ${countdownSec} ثانیه`
                  : 'اسکن خودکار متوقف است'}
            </div>
            <div className="truncate text-[10px] text-slate-400">
              {lastScanAt ? `آخرین: ${formatClock(lastScanAt)}` : 'آماده اسکن'} ·{' '}
              <button
                onClick={() => onNavigate('settings')}
                className="font-semibold text-teal-300 underline decoration-dotted"
              >
                {sourceBadgeFa}
              </button>
              {isDemoAutoAll ? (
                <span className="mr-1 font-semibold text-emerald-300">· دمو نامحدود ✓</span>
              ) : null}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            onClick={onToggleAutoScan}
            aria-label="تغییر وضعیت اسکن خودکار"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/80 text-slate-200 transition active:scale-95"
          >
            {settings.autoScanEnabled ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <button
            onClick={onScanNow}
            disabled={isScanning}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-400 px-3 text-xs font-bold text-slate-950 transition active:scale-95 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
            اسکن
          </button>
        </div>
      </section>

      {/* Horizontal Watchlist Strip + Quick Verified Coin Adder */}
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <TrendingUp className="h-4 w-4 text-teal-400" />
            ارزهای تحت نظر ({settings.watchlist.length})
          </h2>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setShowQuickAdd((v) => !v);
                setAddFeedback(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-500/15 px-2 py-1 text-[10px] font-bold text-teal-300 ring-1 ring-teal-500/30"
            >
              <Plus className="h-3 w-3" />
              افزودن ارز
            </button>
            <button
              onClick={() => onNavigate('settings')}
              className="text-[10px] text-slate-400 hover:text-slate-200"
            >
              مدیریت
            </button>
          </div>
        </div>

        {showQuickAdd && (
          <div className="glass-elevated mb-2.5 rounded-2xl p-3">
            <div className="text-[10px] text-slate-300">
              نام ارز را وارد کنید تا قیمت دقیق و زنده آن مستقیم از صرافی ({settings.exchange.toUpperCase()} و صرافی‌های کمکی) بررسی و اضافه شود:
            </div>
            <div className="mt-2 flex gap-1.5">
              <input
                type="text"
                dir="ltr"
                value={coinInput}
                onChange={(e) => setCoinInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleQuickAdd()}
                placeholder="PEPE, AVAX, SUI, 1000SHIB..."
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none"
              />
              <button
                onClick={handleQuickAdd}
                disabled={addingCoin}
                className="inline-flex items-center gap-1 rounded-xl bg-teal-400 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-60"
              >
                {addingCoin ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                تأیید
              </button>
            </div>
            {addFeedback && (
              <div
                className={`mt-2 rounded-lg px-2.5 py-1.5 text-[10px] font-medium ${
                  addFeedback.ok ? 'bg-emerald-500/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'
                }`}
              >
                {addFeedback.msg}
              </div>
            )}
          </div>
        )}

        <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
          {settings.watchlist.map((sym) => {
            const t = tickers[sym];
            const a = analyses[sym];
            const err = fetchErrors[sym];
            const up = (t?.change24hPct ?? 0) >= 0;
            return (
              <button
                key={sym}
                onClick={() => onSelectSymbol(sym)}
                className={`glass-card w-36 shrink-0 rounded-xl p-2.5 text-right transition active:scale-[0.98] ${
                  err ? 'border-rose-500/35' : 'hover:border-teal-400/40'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="ltr-num truncate text-xs font-extrabold text-white">{shortSymbol(sym)}</span>
                  {a ? (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold ${
                        a.side === 'LONG'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : a.side === 'SHORT'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {a.side === 'NEUTRAL' ? `${a.grade} · ${a.confidence}%` : `${a.grade} ${a.side}`}
                    </span>
                  ) : err ? (
                    <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                  ) : null}
                </div>
                <div className="flex items-center justify-between text-[9px] text-slate-400">
                  <span className="truncate">{COIN_NAME_FA[sym] ?? sym}</span>
                  {t && <span className="ltr-num shrink-0 text-slate-500">{PROVIDER_LABEL[t.source]}</span>}
                </div>
                <div className="ltr-num mt-1.5 text-xs font-bold text-slate-100">
                  {t ? `$${formatPrice(t.price)}` : err ? 'خطای قیمت' : '—'}
                </div>
                <div className={`ltr-num text-[10px] font-semibold ${up ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {t ? formatPct(t.change24hPct) : err ? 'دریافت نشد' : '—'}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Active AI Opportunities */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <Sparkles className="h-4 w-4 text-teal-400" />
            سیگنال‌های تأییدشده ۱۶ فکتوره APEX ({activeSetups.length})
          </h2>
          <button
            onClick={() => onNavigate('analyzer')}
            className="inline-flex items-center text-[11px] text-slate-400 hover:text-teal-300"
          >
            نمودار کامل
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        </div>

        {rankedAnalyses.length === 0 ? (
          <div className="glass-card rounded-2xl p-6 text-center text-xs text-slate-400">
            {isScanning
              ? 'در حال دریافت قیمت زنده و تحلیل ارزها...'
              : 'هنوز تحلیلی آماده نشده؛ روی دکمه «اسکن» بزنید.'}
          </div>
        ) : activeSetups.length === 0 ? (
          <div className="glass-card rounded-2xl p-4">
            <div className="text-xs font-semibold text-amber-300">
              در این لحظه سیگنال باکیفیت گرید {settings.risk.minSignalGrade} به بالا (اطمینان ≥ {settings.risk.minConfidence + brain.adaptiveConfidenceBoost}%) شکل نگرفته است.
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              فیلتر ۱۶ فکتوره APEX (۳ تایم‌فریم + هرست/آنتروپی + دفتر سفارش + مشتقات OI + آلفای BTC + ایچیموکو + شکار نقدینگی) از ورودهای کم‌احتمال جلوگیری می‌کند. سیگنال‌های امتیاز پایین نیز در دمو با نصف ریسک تست و پایش سایه می‌شوند. نزدیک‌ترین کاندیدها:
            </p>
            <div className="mt-3 space-y-2">
              {rankedAnalyses.slice(0, 3).map((a) => (
                <button
                  key={a.symbol}
                  onClick={() => onSelectSymbol(a.symbol)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-right transition hover:border-slate-700"
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="ltr-num text-xs font-bold text-white">{a.symbol}</span>
                      <span className={`ltr-num rounded px-1.5 py-0.5 text-[9px] font-extrabold ${GRADE_STYLE[a.grade]}`}>
                        {a.grade}
                      </span>
                      <span className="text-[10px] text-slate-400">{a.regimeLabelFa}</span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      {a.candidateSide === 'LONG' ? 'تمایل صعودی' : 'تمایل نزولی'} · اجماع {a.consensusPct}% · {a.familiesAgreed}/4 خانواده
                    </div>
                  </div>
                  <div className="ltr-num text-xs font-bold text-slate-200">{a.confidence}%</div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          activeSetups.slice(0, 6).map((a) => {
            const isLong = a.side === 'LONG';
            const alreadyOpen = openSignals.some((s) => s.symbol === a.symbol);
            return (
              <div
                key={a.symbol}
                className={`glass-card rounded-2xl border p-3.5 ${
                  isLong ? 'border-emerald-500/25' : 'border-rose-500/25'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button onClick={() => onSelectSymbol(a.symbol)} className="text-right">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="ltr-num text-sm font-extrabold text-white">{a.symbol}</span>
                      <span className={`ltr-num rounded-md px-1.5 py-0.5 text-[10px] font-black ${GRADE_STYLE[a.grade]}`}>
                        {a.grade}
                      </span>
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold ${
                          isLong ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {isLong ? 'خرید · LONG' : 'فروش · SHORT'}
                      </span>
                      <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {a.regimeLabelFa}
                      </span>
                    </div>
                    <div className="mt-1 text-[10px] text-slate-400">
                      {PROVIDER_LABEL[a.source]} · تایم {a.timeframe}/{a.higherTimeframe}/{a.macroTimeframe} · اجماع {a.consensusPct}% · R:R{' '}
                      <span className="ltr-num text-teal-300">1:{a.riskRewardTP2}</span>
                    </div>
                  </button>
                  <div className="shrink-0 text-left">
                    <div className="text-[10px] text-slate-400">اطمینان AI</div>
                    <div className={`ltr-num text-base font-extrabold ${isLong ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {a.confidence}%
                    </div>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-4 gap-1.5 rounded-xl bg-slate-950/60 p-2 text-center">
                  <div>
                    <div className="text-[9px] text-slate-400">ورود</div>
                    <div className="ltr-num text-[11px] font-bold text-sky-300">{formatPrice(a.entry)}</div>
                  </div>
                  <div>
                    <div className="text-[9px] text-slate-400">حد ضرر SL</div>
                    <div className="ltr-num text-[11px] font-bold text-rose-300">{formatPrice(a.stopLoss)}</div>
                  </div>
                  <div>
                    <div className="text-[9px] text-slate-400">تارگت 1</div>
                    <div className="ltr-num text-[11px] font-bold text-emerald-300">{formatPrice(a.takeProfits[0])}</div>
                  </div>
                  <div>
                    <div className="text-[9px] text-slate-400">تارگت 2</div>
                    <div className="ltr-num text-[11px] font-bold text-teal-300">{formatPrice(a.takeProfits[1])}</div>
                  </div>
                </div>

                {a.reasonsFa[0] && (
                  <p className="mt-2 truncate text-[11px] text-slate-300">• {a.reasonsFa[0]}</p>
                )}

                <div className="mt-3 flex items-center gap-2">
                  <button
                    onClick={() => (alreadyOpen ? onNavigate('signals') : onOpenSignal(a))}
                    className={`flex-1 rounded-xl py-2 text-xs font-bold transition active:scale-[0.99] ${
                      alreadyOpen
                        ? 'border border-teal-500/35 bg-teal-500/10 text-teal-200'
                        : isLong
                          ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                          : 'bg-rose-500 text-white hover:bg-rose-400'
                    }`}
                  >
                    {alreadyOpen
                      ? 'باز شده و در حال پایش SL/TP ✓ (مشاهده)'
                      : settings.executionMode === 'paper'
                        ? 'باز کردن در دمو + پایش SL/TP'
                        : `ارسال سفارش به ${settings.exchange.toUpperCase()}`}
                  </button>
                  <button
                    onClick={() => onSelectSymbol(a.symbol)}
                    className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200"
                  >
                    جزئیات
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Open Signals Quick Preview */}
      {openSignals.length > 0 && (
        <section className="glass-card rounded-2xl p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <Activity className="h-4 w-4 text-amber-400" />
              پایش لحظه‌ای سیگنال‌های باز ({openSignals.length})
            </h2>
            <button onClick={() => onNavigate('signals')} className="text-[11px] text-teal-300">
              مشاهده همه
            </button>
          </div>
          <div className="space-y-2">
            {openSignals.slice(0, 4).map((s) => (
              <div
                key={s.id}
                onClick={() => onNavigate('signals')}
                className="flex cursor-pointer items-center justify-between rounded-xl bg-slate-900/75 px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      s.side === 'LONG' ? 'bg-emerald-400' : 'bg-rose-400'
                    }`}
                  />
                  <span className="ltr-num text-xs font-bold text-white">{s.symbol}</span>
                  {s.grade && (
                    <span className={`ltr-num rounded px-1 py-0.5 text-[9px] font-bold ${GRADE_STYLE[s.grade]}`}>
                      {s.grade}
                    </span>
                  )}
                  <span className="text-[10px] text-slate-400">
                    {s.side} · {s.leverage}x
                  </span>
                </div>
                <div className="text-left">
                  <div
                    className={`ltr-num text-xs font-bold ${
                      s.totalPnlUsdt >= 0 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {formatUsdt(s.totalPnlUsdt, true)}
                  </div>
                  <div className="ltr-num text-[10px] text-slate-400">{formatR(s.rMultiple)}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Activity Feed */}
      <section className="glass-card rounded-2xl p-3.5">
        <h2 className="mb-2 text-xs font-bold text-slate-300">گزارش فعالیت هوش مصنوعی</h2>
        <div className="max-h-36 space-y-1.5 overflow-y-auto text-[11px]">
          {logs.length === 0 ? (
            <div className="text-slate-500">هنوز رویدادی ثبت نشده است.</div>
          ) : (
            logs.slice(0, 12).map((log) => (
              <div key={log.id} className="flex items-start gap-2 text-slate-300">
                <span className="ltr-num shrink-0 text-[10px] text-slate-500">{formatClock(log.timestamp)}</span>
                <span
                  className={
                    log.level === 'success'
                      ? 'text-emerald-300'
                      : log.level === 'warning'
                        ? 'text-amber-300'
                        : log.level === 'error'
                          ? 'text-rose-300'
                          : 'text-slate-300'
                  }
                >
                  {log.messageFa}
                </span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Honest Risk Notice */}
      <div className="flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-[10px] leading-relaxed text-amber-200/80">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <span>
          هشدار ریسک: هیچ الگوریتمی سود ۱۰۰٪ را در بازار رمزارز تضمین نمی‌کند. در حالت دمو ربات همه سیگنال‌هایش را خودکار باز می‌کند تا عملکرد واقعی را بسنجید و مدل یاد بگیرد. قبل از فعال‌سازی ترید واقعی با کلید API حتماً مجوز برداشت (Withdraw) را غیرفعال کنید.
        </span>
      </div>
    </div>
  );
}
