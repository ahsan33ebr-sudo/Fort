import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Brain,
  ChevronLeft,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  COIN_NAME_FA,
  type AIBrainState,
  type ActivityLog,
  type AnalysisResult,
  type AppSettings,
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

interface DashboardTabProps {
  settings: AppSettings;
  brain: AIBrainState;
  equityUsdt: number;
  realizedPnlUsdt: number;
  unrealizedPnlUsdt: number;
  tickers: Record<string, TickerInfo>;
  analyses: Record<string, AnalysisResult>;
  signals: TrackedSignal[];
  logs: ActivityLog[];
  isScanning: boolean;
  countdownSec: number;
  lastScanAt: number | null;
  onScanNow: () => void;
  onToggleAutoScan: () => void;
  onSelectSymbol: (symbol: string) => void;
  onOpenSignal: (analysis: AnalysisResult) => void;
  onNavigate: (tab: 'dashboard' | 'analyzer' | 'signals' | 'channels' | 'brain' | 'settings') => void;
}

export function DashboardTab({
  settings,
  brain,
  equityUsdt,
  realizedPnlUsdt,
  unrealizedPnlUsdt,
  tickers,
  analyses,
  signals,
  logs,
  isScanning,
  countdownSec,
  lastScanAt,
  onScanNow,
  onToggleAutoScan,
  onSelectSymbol,
  onOpenSignal,
  onNavigate,
}: DashboardTabProps) {
  const summary = getBrainSummary(brain);
  const openSignals = signals.filter(isSignalOpen);
  const totalPnl = realizedPnlUsdt + unrealizedPnlUsdt;
  const totalPnlPct =
    settings.paperInitialBalance > 0 ? (totalPnl / settings.paperInitialBalance) * 100 : 0;

  const rankedAnalyses = Object.values(analyses).sort((a, b) => {
    const aActive = a.side !== 'NEUTRAL' ? 1 : 0;
    const bActive = b.side !== 'NEUTRAL' ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    return b.confidence - a.confidence;
  });

  const activeSetups = rankedAnalyses.filter((a) => a.side !== 'NEUTRAL');

  return (
    <div className="space-y-4">
      {/* Portfolio & AI Status Hero Card */}
      <section className="glass-card relative overflow-hidden rounded-2xl p-4">
        <div className="pointer-events-none absolute -left-16 -top-16 h-44 w-44 rounded-full bg-teal-500/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -right-12 h-40 w-40 rounded-full bg-violet-500/10 blur-3xl" />

        <div className="relative flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>
                {settings.executionMode === 'paper'
                  ? 'موجودی حساب دمو (Paper)'
                  : `حساب واقعی (${settings.exchange.toUpperCase()})`}
              </span>
              <span className="rounded-full bg-slate-800/90 px-2 py-0.5 text-[10px] text-teal-300">
                تایم {settings.timeframe}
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
                ? `در حال تحلیل ${settings.watchlist.length} ارز...`
                : settings.autoScanEnabled
                  ? `اسکن خودکار فعال · بعدی تا ${countdownSec} ثانیه`
                  : 'اسکن خودکار متوقف است'}
            </div>
            <div className="text-[10px] text-slate-400">
              {lastScanAt ? `آخرین بررسی: ${formatClock(lastScanAt)}` : 'آماده اسکن بازار'} ·{' '}
              {settings.risk.autoExecuteAiSignals ? 'ترید خودکار روشن' : 'تأیید دستی ترید'}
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

      {/* Horizontal Watchlist Strip */}
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <TrendingUp className="h-4 w-4 text-teal-400" />
            ارزهای تحت نظر ({settings.watchlist.length})
          </h2>
          <button
            onClick={() => onNavigate('settings')}
            className="text-[11px] font-medium text-teal-300 hover:underline"
          >
            مدیریت لیست
          </button>
        </div>
        <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
          {settings.watchlist.map((sym) => {
            const t = tickers[sym];
            const a = analyses[sym];
            const up = (t?.change24hPct ?? 0) >= 0;
            return (
              <button
                key={sym}
                onClick={() => onSelectSymbol(sym)}
                className="glass-card w-32 shrink-0 rounded-xl p-2.5 text-right transition hover:border-teal-400/40 active:scale-[0.98]"
              >
                <div className="flex items-center justify-between">
                  <span className="ltr-num text-xs font-extrabold text-white">{shortSymbol(sym)}</span>
                  {a && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold ${
                        a.side === 'LONG'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : a.side === 'SHORT'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {a.side === 'NEUTRAL' ? `${a.confidence}%` : a.side}
                    </span>
                  )}
                </div>
                <div className="truncate text-[10px] text-slate-400">{COIN_NAME_FA[sym] ?? sym}</div>
                <div className="ltr-num mt-1.5 text-xs font-bold text-slate-100">
                  {t ? `$${formatPrice(t.price)}` : '—'}
                </div>
                <div className={`ltr-num text-[10px] font-semibold ${up ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {t ? formatPct(t.change24hPct) : '—'}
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
            سیگنال‌های پیشنهادی هوش مصنوعی ({activeSetups.length})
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
            هنوز تحلیلی آماده نشده؛ روی دکمه «اسکن» بزنید.
          </div>
        ) : activeSetups.length === 0 ? (
          <div className="glass-card rounded-2xl p-4">
            <div className="text-xs font-semibold text-amber-300">
              در حال حاضر سیگنال باکیفیت بالای {settings.risk.minConfidence + brain.adaptiveConfidenceBoost}% پیدا نشد.
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Fort AI از صدور سیگنال‌های ضعیف یا متضاد جلوگیری می‌کند. نزدیک‌ترین کاندیدها را می‌توانید در پایین ببینید و روی هر ارز برای بررسی کامل کلیک کنید:
            </p>
            <div className="mt-3 space-y-2">
              {rankedAnalyses.slice(0, 3).map((a) => (
                <button
                  key={a.symbol}
                  onClick={() => onSelectSymbol(a.symbol)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-right transition hover:border-slate-700"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="ltr-num text-xs font-bold text-white">{a.symbol}</span>
                      <span className="text-[10px] text-slate-400">{a.regimeLabelFa}</span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      تمایل: {a.rawScore >= 0 ? 'صعودی خفیف' : 'نزولی خفیف'} · اجماع {a.consensusPct}%
                    </div>
                  </div>
                  <div className="ltr-num text-xs font-bold text-slate-200">{a.confidence}%</div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          activeSetups.slice(0, 5).map((a) => {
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
                    <div className="flex items-center gap-2">
                      <span className="ltr-num text-sm font-extrabold text-white">{a.symbol}</span>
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
                    <div className="mt-1 text-[11px] text-slate-400">
                      {COIN_NAME_FA[a.symbol] ?? ''} · تایم {a.timeframe} · اجماع {a.consensusPct}% · R:R{' '}
                      <span className="ltr-num text-teal-300">1:{a.riskRewardTP2}</span>
                    </div>
                  </button>
                  <div className="text-left">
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
                    onClick={() => onOpenSignal(a)}
                    disabled={alreadyOpen}
                    className={`flex-1 rounded-xl py-2 text-xs font-bold transition active:scale-[0.99] disabled:opacity-50 ${
                      isLong
                        ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                        : 'bg-rose-500 text-white hover:bg-rose-400'
                    }`}
                  >
                    {alreadyOpen
                      ? 'پوزیشن فعال روی این ارز وجود دارد'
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
              پایش لحظه‌ای سیگنال‌های باز
            </h2>
            <button onClick={() => onNavigate('signals')} className="text-[11px] text-teal-300">
              مشاهده همه
            </button>
          </div>
          <div className="space-y-2">
            {openSignals.slice(0, 3).map((s) => (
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
            logs.slice(0, 10).map((log) => (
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
          هشدار ریسک: هیچ هوش مصنوعی نمی‌تواند سود ۱۰۰٪ را در بازار رمزارز تضمین کند. قبل از فعال‌سازی ترید واقعی با کلید API، حتماً عملکرد استراتژی و یادگیری مدل را در حالت دمو (Paper) و بک‌تست آزمایش کنید و هیچ‌گاه مجوز برداشت (Withdraw) به کلید API ندهید.
        </span>
      </div>
    </div>
  );
}
