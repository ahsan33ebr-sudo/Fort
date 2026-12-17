import { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Brain,
  FlaskConical,
  Loader2,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import {
  FACTOR_META,
  REGIME_LABEL_FA,
  type AIBrainState,
  type BacktestReport,
  type MarketRegime,
} from '../types/trading';
import { ALL_ARCHETYPES, ALL_FACTORS, ALL_GRADES, ALL_REGIMES, getBrainSummary } from '../engine/learner';
import { ARCHETYPE_LABEL_FA } from '../engine/apexMicrostructure';
import { formatR, formatTimeAgoFa, formatUsdt } from '../utils/format';

interface BrainTabProps {
  brain: AIBrainState;
  backtestReport: BacktestReport | null;
  isBacktesting: boolean;
  onRunBacktest: (applyLearning: boolean) => void;
  onResetBrain: () => void;
}

export function BrainTab({
  brain,
  backtestReport,
  isBacktesting,
  onRunBacktest,
  onResetBrain,
}: BrainTabProps) {
  const [selectedRegime, setSelectedRegime] = useState<MarketRegime>('TRENDING_UP');
  const [confirmReset, setConfirmReset] = useState(false);

  const summary = getBrainSummary(brain);
  const weights = brain.weights[selectedRegime];

  const symbolEntries = Object.entries(brain.symbolStats ?? {})
    .filter(([, st]) => st.wins + st.losses > 0)
    .sort((a, b) => b[1].totalR - a[1].totalR);

  return (
    <div className="space-y-4">
      {/* Brain Overview */}
      <section className="glass-card relative overflow-hidden rounded-2xl p-4">
        <div className="pointer-events-none absolute -left-10 -top-10 h-36 w-36 rounded-full bg-violet-500/15 blur-3xl" />
        <div className="relative flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Brain className="h-5 w-5 text-violet-300" />
              <h1 className="text-sm font-extrabold text-white">موتور یادگیری خودآموز ۱۶ فکتوره APEX</h1>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              پس از بسته شدن هر سیگنال <strong>خود ربات</strong> (کانال‌ها جدا هستند)، Fort AI وزن ۱۶ ماژول را در همان رژیم، آمار ارز، درجه کیفیت (A+/A/B/C)، نوع ارز و کالیبراسیون Platt را آپدیت می‌کند — و از سیگنال‌های ردشده (سایه) نیز یاد می‌گیرد.
            </p>
          </div>
          <span className="ltr-num shrink-0 rounded-xl bg-violet-500/20 px-2.5 py-1 text-xs font-black text-violet-200">
            v{brain.generation}
          </span>
        </div>

        <div className="relative mt-4 grid grid-cols-4 gap-2 text-center">
          <div className="rounded-xl bg-slate-900/80 p-2">
            <div className="text-[9px] text-slate-400">معاملات آموخته</div>
            <div className="ltr-num text-sm font-bold text-white">{brain.totalLearned}</div>
          </div>
          <div className="rounded-xl bg-slate-900/80 p-2">
            <div className="text-[9px] text-slate-400">نرخ برد</div>
            <div className="ltr-num text-sm font-bold text-emerald-300">
              {summary.decided > 0 ? `${summary.winRatePct.toFixed(1)}%` : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-slate-900/80 p-2">
            <div className="text-[9px] text-slate-400">ضریب SL (ATR)</div>
            <div className="ltr-num text-sm font-bold text-sky-300">{brain.slAtrMultiplier.toFixed(2)}x</div>
          </div>
          <div className="rounded-xl bg-slate-900/80 p-2">
            <div className="text-[9px] text-slate-400">سخت‌گیری فیلتر</div>
            <div className="ltr-num text-sm font-bold text-amber-300">+{brain.adaptiveConfidenceBoost}%</div>
          </div>
        </div>

        <div className="mt-2.5 flex items-center justify-between text-[10px] text-slate-400">
          <span>
            مجموع سود/ضرر یادگیری:{' '}
            <strong className={`ltr-num ${brain.totalR >= 0 ? 'text-teal-300' : 'text-rose-300'}`}>
              {formatR(brain.totalR)}
            </strong>{' '}
            · برد: {brain.wins} / ضرر: {brain.losses}
          </span>
          <span className="ltr-num">
            پرافیت‌فکتور: {summary.decided > 0 ? summary.profitFactor.toFixed(2) : '—'}
          </span>
        </div>
      </section>

      {/* Walk-Forward Backtester & Offline Training */}
      <section className="glass-card rounded-2xl p-4">
        <div className="flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-teal-400" />
          <h2 className="text-xs font-bold text-slate-200">بک‌تست واقعی و آموزش روی داده‌های گذشته</h2>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          روی کندل‌های تاریخی ۳ تایم‌فریمی بدون نگاه به آینده (Walk-Forward) اجرا می‌شود و می‌توانید از نتایج آن برای تنظیم خودکار وزن‌های AI استفاده کنید.
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            onClick={() => onRunBacktest(false)}
            disabled={isBacktesting}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 py-2.5 text-xs font-bold text-slate-100 disabled:opacity-50"
          >
            {isBacktesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BarChart3 className="h-3.5 w-3.5" />}
            اجرای بک‌تست (فقط گزارش)
          </button>
          <button
            onClick={() => onRunBacktest(true)}
            disabled={isBacktesting}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-400 py-2.5 text-xs font-extrabold text-slate-950 disabled:opacity-50"
          >
            {isBacktesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Brain className="h-3.5 w-3.5" />}
            بک‌تست + آموزش AI
          </button>
        </div>

        {backtestReport && (
          <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-teal-300">
              <span>گزارش بک‌تست ({backtestReport.symbols.length} ارز · {backtestReport.timeframe})</span>
              <span className="ltr-num">{backtestReport.totalTrades} معامله</span>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1.5 text-center text-[10px]">
              <div className="rounded-lg bg-slate-900 p-2">
                <div className="text-slate-400">نرخ برد</div>
                <div className="ltr-num font-bold text-emerald-300">{backtestReport.winRatePct}%</div>
              </div>
              <div className="rounded-lg bg-slate-900 p-2">
                <div className="text-slate-400">پرافیت‌فکتور</div>
                <div className="ltr-num font-bold text-sky-300">{backtestReport.profitFactor}</div>
              </div>
              <div className="rounded-lg bg-slate-900 p-2">
                <div className="text-slate-400">بازده کل</div>
                <div
                  className={`ltr-num font-bold ${
                    backtestReport.totalReturnPct >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {backtestReport.totalReturnPct >= 0 ? '+' : ''}
                  {backtestReport.totalReturnPct}%
                </div>
              </div>
              <div className="rounded-lg bg-slate-900 p-2">
                <div className="text-slate-400">حداکثر افت</div>
                <div className="ltr-num font-bold text-rose-300">-{backtestReport.maxDrawdownPct}%</div>
              </div>
            </div>
            <div className="mt-2 text-[10px] text-slate-400">
              سرمایه نهایی شبیه‌سازی:{' '}
              <strong className="ltr-num text-white">{formatUsdt(backtestReport.finalBalance)}</strong> · امید ریاضی هر ترید:{' '}
              <strong className="ltr-num text-teal-300">{formatR(backtestReport.expectancyR)}</strong>
            </div>

            {backtestReport.equityCurve.length > 2 && (
              <div className="mt-2.5">
                {(() => {
                  const pts = backtestReport.equityCurve;
                  const min = Math.min(...pts.map((p) => p.balance));
                  const max = Math.max(...pts.map((p) => p.balance));
                  const span = Math.max(max - min, 1);
                  const d = pts
                    .map((p, i) => {
                      const x = (i / (pts.length - 1)) * 300;
                      const y = 60 - ((p.balance - min) / span) * 52 - 4;
                      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ');
                  const positive = pts[pts.length - 1].balance >= pts[0].balance;
                  return (
                    <svg viewBox="0 0 300 64" className="h-16 w-full overflow-visible">
                      <path
                        d={d}
                        fill="none"
                        stroke={positive ? '#2dd4bf' : '#f43f5e'}
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                    </svg>
                  );
                })()}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Per-Regime & Per-Symbol Adaptive Stats */}
      {(brain.totalLearned > 0 || symbolEntries.length > 0) && (
        <section className="glass-card rounded-2xl p-4">
          <h2 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <BarChart3 className="h-4 w-4 text-emerald-400" />
            عملکرد AI به تفکیک رژیم بازار و ارز
          </h2>
          <div className="grid grid-cols-2 gap-1.5 text-[10px]">
            {ALL_REGIMES.map((r) => {
              const st = brain.regimeStats?.[r];
              const tot = st ? st.wins + st.losses : 0;
              if (tot === 0) return null;
              const wr = Math.round((st.wins / tot) * 100);
              return (
                <div key={r} className="flex items-center justify-between rounded-xl bg-slate-900/75 px-2.5 py-2">
                  <div>
                    <div className="font-bold text-slate-100">{REGIME_LABEL_FA[r]}</div>
                    <div className="ltr-num text-[9px] text-slate-400">
                      {st.wins}W / {st.losses}L ({wr}%)
                    </div>
                  </div>
                  <span className={`ltr-num font-bold ${st.totalR >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {formatR(st.totalR)}
                  </span>
                </div>
              );
            })}
          </div>
          {symbolEntries.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px]">
              {symbolEntries.slice(0, 12).map(([sym, st]) => {
                const wr = Math.round((st.wins / (st.wins + st.losses)) * 100);
                return (
                  <span
                    key={sym}
                    className={`ltr-num rounded-lg border px-2 py-1 font-semibold ${
                      st.totalR >= 0
                        ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
                        : 'border-rose-500/25 bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    {sym.replace('USDT', '')} {st.wins}W/{st.losses}L ({wr}%) · {formatR(st.totalR)}
                  </span>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Grade Breakdown (A+/A/B/C) & Counterfactual Shadow Learning */}
      <section className="glass-card rounded-2xl p-4 space-y-3">
        <div>
          <h2 className="text-xs font-bold text-slate-200">عملکرد به تفکیک درجه کیفیت (آیا امتیاز پایین هم سود می‌دهد؟)</h2>
          <div className="mt-2 grid grid-cols-4 gap-1.5 text-center text-[10px]">
            {ALL_GRADES.map((g) => {
              const st = brain.gradeStats?.[g] ?? { wins: 0, losses: 0, totalR: 0, totalPnlUsdt: 0 };
              const n = st.wins + st.losses;
              const wr = n > 0 ? Math.round((st.wins / n) * 100) : 0;
              return (
                <div key={g} className="rounded-xl bg-slate-900/80 p-2">
                  <div className="ltr-num text-xs font-black text-white">{g}</div>
                  <div className="ltr-num mt-0.5 text-[9px] text-slate-400">
                    {st.wins}W / {st.losses}L
                  </div>
                  <div className="ltr-num font-bold text-sky-300">{n > 0 ? `${wr}%` : '—'}</div>
                  <div className={`ltr-num text-[9px] font-bold ${st.totalR >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {formatR(st.totalR)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="border-t border-slate-800/80 pt-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-amber-200">پایش سایه (سیگنال‌های ردشده / امتیاز پایین)</h2>
            <span className="ltr-num rounded-full bg-amber-500/15 px-2 py-0.5 text-[9px] font-bold text-amber-200">
              {brain.shadowSetups?.length ?? 0} در حال پایش
            </span>
          </div>
          <p className="mt-0.5 text-[10px] text-slate-400">
            سیگنال‌هایی که فیلتر آن‌ها را رد کرد به‌صورت مجازی دنبال می‌شوند تا AI بفهمد فیلترش سود را از دست داده یا جلوی ضرر را گرفته (بدون تغییر در موجودی واقعی).
          </p>
          <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[10px]">
            <div className="rounded-xl bg-slate-900/80 p-2">
              <div className="text-[9px] text-slate-400">بررسی‌شده</div>
              <div className="ltr-num text-xs font-extrabold text-white">{brain.shadowStats?.evaluated ?? 0}</div>
            </div>
            <div className="rounded-xl bg-emerald-500/10 p-2">
              <div className="text-[9px] text-emerald-200">برد ازدست‌رفته</div>
              <div className="ltr-num text-xs font-extrabold text-emerald-300">
                {brain.shadowStats?.wouldWin ?? 0} ({formatR(brain.shadowStats?.missedR ?? 0)})
              </div>
            </div>
            <div className="rounded-xl bg-rose-500/10 p-2">
              <div className="text-[9px] text-rose-200">ضرر جلوگیری‌شده</div>
              <div className="ltr-num text-xs font-extrabold text-rose-300">
                {brain.shadowStats?.wouldLoss ?? 0} ({formatR(brain.shadowStats?.avoidedLossR ?? 0)})
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-800/80 pt-3">
          <h2 className="text-xs font-bold text-slate-200">عملکرد به تفکیک خانواده ارز (Major / Alt / Meme)</h2>
          <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px]">
            {ALL_ARCHETYPES.map((a) => {
              const st = brain.archetypeStats?.[a] ?? { wins: 0, losses: 0, totalR: 0, totalPnlUsdt: 0 };
              const n = st.wins + st.losses;
              return (
                <div key={a} className="flex items-center justify-between rounded-xl bg-slate-900/80 px-2.5 py-1.5">
                  <div>
                    <div className="font-semibold text-slate-200">{ARCHETYPE_LABEL_FA[a]}</div>
                    <div className="ltr-num text-[9px] text-slate-400">
                      {n > 0 ? `${st.wins}W/${st.losses}L (${Math.round((st.wins / n) * 100)}%)` : 'بدون داده'}
                    </div>
                  </div>
                  <span className={`ltr-num font-bold ${st.totalR >= 0 ? 'text-teal-300' : 'text-rose-300'}`}>
                    {formatR(st.totalR)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Learned 16-Factor Weights per Regime */}
      <section className="glass-card rounded-2xl p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <Sliders className="h-4 w-4 text-violet-400" />
            وزن ۱۶ فکتور در هر رژیم بازار
          </h2>
          <span className="text-[10px] text-slate-400">محدوده مجاز: 0.25 تا 2.40</span>
        </div>

        <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto pb-1">
          {ALL_REGIMES.map((r) => (
            <button
              key={r}
              onClick={() => setSelectedRegime(r)}
              className={`shrink-0 rounded-xl px-2.5 py-1 text-[10px] font-bold transition ${
                selectedRegime === r
                  ? 'bg-violet-500 text-white'
                  : 'bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {REGIME_LABEL_FA[r]}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          {ALL_FACTORS.map((fid) => {
            const meta = FACTOR_META[fid];
            const w = weights?.[fid] ?? 1;
            const pct = Math.min(100, (w / 2.4) * 100);
            const acc = brain.factorStats?.[fid] ?? { wins: 0, losses: 0 };
            const total = acc.wins + acc.losses;
            const accPct = total > 0 ? Math.round((acc.wins / total) * 100) : null;
            return (
              <div key={fid} className="rounded-xl bg-slate-900/70 px-3 py-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-200">{meta.labelFa}</span>
                  <div className="flex items-center gap-2">
                    {accPct !== null && (
                      <span className="ltr-num text-[10px] text-slate-400">دقت: {accPct}%</span>
                    )}
                    <span className="ltr-num font-bold text-violet-300">{w.toFixed(2)}</span>
                  </div>
                </div>
                <div dir="ltr" className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      w >= 1.15 ? 'bg-teal-400' : w >= 0.8 ? 'bg-violet-400' : 'bg-amber-400'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Self-Learning Lessons Journal */}
      <section className="glass-card rounded-2xl p-4">
        <h2 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-slate-200">
          <BookOpen className="h-4 w-4 text-sky-400" />
          دفترچه درس‌های یادگیری هوش مصنوعی ({brain.lessons.length})
        </h2>

        {brain.lessons.length === 0 ? (
          <div className="text-center text-[11px] text-slate-500">
            هنوز معامله‌ای بسته نشده است. به محض بسته شدن اولین سیگنال، تحلیل دلیل سود/ضرر اینجا ثبت می‌شود.
          </div>
        ) : (
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {brain.lessons.slice(0, 20).map((lesson) => (
              <div
                key={lesson.id}
                className={`rounded-xl border p-2.5 text-[11px] ${
                  lesson.outcome === 'WIN'
                    ? 'border-emerald-500/20 bg-emerald-500/5'
                    : 'border-rose-500/20 bg-rose-500/5'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="ltr-num font-bold text-white">{lesson.symbol}</span>
                    <span className="text-[10px] text-slate-400">{lesson.side}</span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] text-slate-300">
                      {REGIME_LABEL_FA[lesson.regime]}
                    </span>
                  </div>
                  <span
                    className={`ltr-num font-bold ${
                      lesson.outcome === 'WIN' ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {lesson.outcome} · {formatR(lesson.rMultiple)}
                  </span>
                </div>
                <p className="mt-1 leading-relaxed text-slate-300">{lesson.diagnosisFa}</p>
                <div className="mt-1 flex items-center justify-between text-[9px] text-slate-500">
                  <span>{lesson.adjustmentsFa[0] ?? ''}</span>
                  <span>{formatTimeAgoFa(lesson.createdAt)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Reset Brain */}
      <div className="flex justify-end">
        {!confirmReset ? (
          <button
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-[11px] text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            بازنشانی مغز AI به تنظیمات اولیه
          </button>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2">
            <span className="text-[11px] text-rose-200">مطمئن هستید؟ همه وزن‌های آموخته‌شده پاک می‌شوند.</span>
            <button
              onClick={() => {
                onResetBrain();
                setConfirmReset(false);
              }}
              className="rounded-lg bg-rose-500 px-2.5 py-1 text-[10px] font-bold text-white"
            >
              بله، پاک شود
            </button>
            <button
              onClick={() => setConfirmReset(false)}
              className="rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] text-slate-200"
            >
              انصراف
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
