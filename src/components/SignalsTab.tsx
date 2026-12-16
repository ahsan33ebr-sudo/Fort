import { useState } from 'react';
import {
  Activity,
  Brain,
  CheckCircle2,
  Clock,
  Shield,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  REGIME_LABEL_FA,
  type LearningLesson,
  type TrackedSignal,
} from '../types/trading';
import { isSignalOpen } from '../engine/tracker';
import {
  clamp,
  formatDurationFa,
  formatPct,
  formatPrice,
  formatR,
  formatTimeAgoFa,
  formatUsdt,
} from '../utils/format';

interface SignalsTabProps {
  signals: TrackedSignal[];
  lessonsById: Record<string, LearningLesson>;
  onCloseSignal: (id: string) => void;
  onClearHistory: () => void;
  onSelectSymbol: (symbol: string) => void;
}

const STATUS_BADGE: Record<TrackedSignal['status'], { label: string; cls: string }> = {
  PENDING: { label: 'در انتظار ورود', cls: 'bg-sky-500/15 text-sky-300' },
  ACTIVE: { label: 'فعال · در حال پایش', cls: 'bg-amber-500/15 text-amber-300' },
  TP1_HIT: { label: 'TP1 خورد ✓', cls: 'bg-emerald-500/20 text-emerald-300' },
  TP2_HIT: { label: 'TP2 خورد ✓✓', cls: 'bg-teal-500/20 text-teal-200' },
  WIN: { label: 'سود (WIN)', cls: 'bg-emerald-500/25 text-emerald-200' },
  LOSS: { label: 'ضرر (LOSS)', cls: 'bg-rose-500/25 text-rose-200' },
  EXPIRED: { label: 'منقضی شده', cls: 'bg-slate-700/80 text-slate-300' },
  CANCELLED: { label: 'لغو شده', cls: 'bg-slate-700/80 text-slate-300' },
};

const SOURCE_LABEL: Record<TrackedSignal['source'], string> = {
  ai: 'هوش مصنوعی Fort',
  telegram: 'کانال تلگرام',
  notification: 'اعلان اندروید',
  manual: 'ورود دستی/کانال',
};

export function SignalsTab({
  signals,
  lessonsById,
  onCloseSignal,
  onClearHistory,
  onSelectSymbol,
}: SignalsTabProps) {
  const [filter, setFilter] = useState<'open' | 'history'>('open');
  const openList = signals.filter(isSignalOpen);
  const closedList = signals.filter((s) => !isSignalOpen(s));

  const wins = closedList.filter((s) => s.status === 'WIN').length;
  const losses = closedList.filter((s) => s.status === 'LOSS').length;
  const winRate = wins + losses > 0 ? Math.round((wins / (wins + losses)) * 100) : 0;

  const list = filter === 'open' ? openList : closedList;

  return (
    <div className="space-y-4">
      {/* Sub-tabs */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-900/90 p-1.5">
        <button
          onClick={() => setFilter('open')}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
            filter === 'open' ? 'bg-teal-400 text-slate-950' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Activity className="h-3.5 w-3.5" />
          فعال ({openList.length})
        </button>
        <button
          onClick={() => setFilter('history')}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
            filter === 'history' ? 'bg-teal-400 text-slate-950' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          تاریخچه ({closedList.length})
        </button>
      </div>

      {/* History Summary Strip */}
      {filter === 'history' && closedList.length > 0 && (
        <div className="glass-elevated flex items-center justify-between rounded-2xl px-4 py-2.5 text-xs">
          <div className="flex items-center gap-4">
            <span className="text-emerald-300">
              برد: <strong className="ltr-num">{wins}</strong>
            </span>
            <span className="text-rose-300">
              ضرر: <strong className="ltr-num">{losses}</strong>
            </span>
            <span className="text-sky-300">
              نرخ برد: <strong className="ltr-num">{winRate}%</strong>
            </span>
          </div>
          <button
            onClick={onClearHistory}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] text-slate-300 hover:bg-rose-500/20 hover:text-rose-300"
          >
            <Trash2 className="h-3 w-3" />
            پاکسازی
          </button>
        </div>
      )}

      {/* List */}
      {list.length === 0 ? (
        <div className="glass-card rounded-2xl p-8 text-center">
          <Activity className="mx-auto h-8 w-8 text-slate-600" />
          <div className="mt-2 text-xs font-semibold text-slate-300">
            {filter === 'open' ? 'هیچ سیگنال یا معامله فعالی وجود ندارد' : 'هنوز معامله بسته‌شده‌ای ثبت نشده'}
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            {filter === 'open'
              ? 'از داشبورد یا بخش تحلیل یک سیگنال باز کنید یا در تنظیمات «ترید خودکار» را فعال نمایید.'
              : 'به محض برخورد هر سیگنال به SL یا TP، نتیجه دقیق و درس یادگیری هوش مصنوعی اینجا ثبت می‌شود.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((sig) => {
            const isLong = sig.side === 'LONG';
            const badge = STATUS_BADGE[sig.status];
            const open = isSignalOpen(sig);
            const lesson = sig.lessonId ? lessonsById[sig.lessonId] : undefined;

            // Compute visual position along SL -> final TP bar
            const finalTp = sig.takeProfits[sig.takeProfits.length - 1] ?? sig.entry;
            const lo = Math.min(sig.initialStopLoss, finalTp);
            const hi = Math.max(sig.initialStopLoss, finalTp);
            const span = Math.max(hi - lo, 1e-9);
            const posPct = (px: number) =>
              clamp((isLong ? (px - sig.initialStopLoss) / span : (sig.initialStopLoss - px) / span) * 100, 0, 100);
            const entryPct = posPct(sig.entry);
            const curPct = posPct(sig.currentPrice);

            return (
              <article
                key={sig.id}
                className={`glass-card rounded-2xl border p-3.5 ${
                  open
                    ? 'border-slate-700/80'
                    : sig.status === 'WIN'
                      ? 'border-emerald-500/30'
                      : sig.status === 'LOSS'
                        ? 'border-rose-500/30'
                        : 'border-slate-800'
                }`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <button onClick={() => onSelectSymbol(sig.symbol)} className="text-right">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="ltr-num text-sm font-extrabold text-white">{sig.symbol}</span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                          isLong ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {sig.side} {sig.leverage}x
                      </span>
                      <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {sig.movedToBreakeven && open && (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-teal-500/15 px-1.5 py-0.5 text-[9px] text-teal-300">
                          <Shield className="h-2.5 w-2.5" />
                          ریسک‌فری
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-400">
                      {sig.channelName ? `${SOURCE_LABEL[sig.source]} · ${sig.channelName}` : SOURCE_LABEL[sig.source]} ·{' '}
                      {sig.executionMode === 'paper' ? 'دمو' : `واقعی (${sig.exchangeUsed?.toUpperCase()})`} ·{' '}
                      {formatTimeAgoFa(sig.createdAt)} · مدت: {formatDurationFa(sig.createdAt, sig.closedAt)}
                    </div>
                  </button>

                  <div className="shrink-0 text-left">
                    <div
                      className={`ltr-num text-base font-extrabold ${
                        sig.totalPnlUsdt >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {formatUsdt(sig.totalPnlUsdt, true)}
                    </div>
                    <div className="ltr-num text-[10px] text-slate-400">
                      {formatR(sig.rMultiple)} · {formatPct(sig.pnlPctOnMargin, true, 1)}
                    </div>
                  </div>
                </div>

                {/* Progress Bar: SL -> Entry -> Current -> TPs */}
                <div className="mt-3">
                  <div dir="ltr" className="relative h-2 w-full rounded-full bg-slate-800">
                    <div
                      className="absolute inset-y-0 rounded-full bg-gradient-to-r from-rose-500/70 via-slate-500/50 to-emerald-400/80"
                      style={{ left: '0%', right: '0%', opacity: 0.35 }}
                    />
                    {/* Fill between entry and current */}
                    <div
                      className={`absolute inset-y-0 rounded-full ${
                        curPct >= entryPct ? 'bg-emerald-400' : 'bg-rose-500'
                      }`}
                      style={{
                        left: `${Math.min(entryPct, curPct)}%`,
                        width: `${Math.max(1.5, Math.abs(curPct - entryPct))}%`,
                      }}
                    />
                    {/* Entry marker */}
                    <div
                      className="absolute -top-0.5 h-3 w-0.5 bg-sky-300"
                      style={{ left: `${entryPct}%` }}
                      title="Entry"
                    />
                    {/* Current price dot */}
                    <div
                      className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-slate-950 bg-white shadow"
                      style={{ left: `${curPct}%` }}
                    />
                  </div>
                  <div dir="ltr" className="mt-1 flex justify-between text-[9px] text-slate-400">
                    <span className="text-rose-300">SL {formatPrice(sig.currentStopLoss)}</span>
                    <span className="text-slate-200">
                      {open ? 'NOW' : 'EXIT'} {formatPrice(sig.currentPrice)}
                    </span>
                    <span className="text-emerald-300">TP{sig.takeProfits.length} {formatPrice(finalTp)}</span>
                  </div>
                </div>

                {/* Price levels */}
                <div className="mt-2.5 grid grid-cols-4 gap-1.5 rounded-xl bg-slate-950/60 p-2 text-center text-[10px]">
                  <div>
                    <div className="text-slate-500">ورود</div>
                    <div className="ltr-num font-bold text-sky-300">{formatPrice(sig.entry)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">مارجین / ریسک</div>
                    <div className="ltr-num font-semibold text-slate-200">
                      ${sig.marginUsdt.toFixed(0)} / ${sig.riskUsdt.toFixed(1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">TP1</div>
                    <div
                      className={`ltr-num font-bold ${
                        sig.hitTPIndices.includes(0) ? 'text-emerald-300 line-through' : 'text-slate-200'
                      }`}
                    >
                      {formatPrice(sig.takeProfits[0])}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">TP2</div>
                    <div
                      className={`ltr-num font-bold ${
                        sig.hitTPIndices.includes(1) ? 'text-emerald-300 line-through' : 'text-slate-200'
                      }`}
                    >
                      {formatPrice(sig.takeProfits[1] ?? sig.takeProfits[0])}
                    </div>
                  </div>
                </div>

                {sig.closeReasonFa && (
                  <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-300">
                    {sig.status === 'WIN' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-rose-400" />
                    )}
                    <span>{sig.closeReasonFa}</span>
                  </div>
                )}

                {/* AI Post-Mortem Lesson when closed */}
                {lesson && (
                  <div className="mt-2.5 rounded-xl border border-violet-500/25 bg-violet-500/10 p-2.5 text-[11px]">
                    <div className="flex items-center gap-1.5 font-bold text-violet-200">
                      <Brain className="h-3.5 w-3.5 text-violet-300" />
                      تحلیل خودآموز AI ({REGIME_LABEL_FA[lesson.regime]})
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-200">{lesson.diagnosisFa}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {lesson.adjustmentsFa.slice(0, 2).map((adj, i) => (
                        <span key={i} className="rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[9px] text-violet-200">
                          {adj}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {open && (
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      onClick={() => onSelectSymbol(sig.symbol)}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-slate-200"
                    >
                      نمودار
                    </button>
                    <button
                      onClick={() => onCloseSignal(sig.id)}
                      className="rounded-xl bg-rose-500/20 px-3 py-1.5 text-[11px] font-bold text-rose-200 transition hover:bg-rose-500/30"
                    >
                      {sig.status === 'PENDING' ? 'لغو سفارش' : 'بستن معامله با قیمت بازار'}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
