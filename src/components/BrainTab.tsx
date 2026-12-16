import { useState } from 'react';
import {
  BookOpen,
  Brain,
  Cpu,
  PlayCircle,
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
import { ALL_FACTORS, ALL_REGIMES, BASE_WEIGHTS, getBrainSummary } from '../engine/learner';
import { formatPct, formatR, formatTimeAgoFa, formatUsdt } from '../utils/format';

interface BrainTabProps {
  brain: AIBrainState;
  backtestReport: BacktestReport | null;
  isBacktesting: boolean;
  onRunBacktest: (applyLearning: boolean) => void;
  onResetBrain: () => void;
}

function MiniEquityChart({ points, initial }: { points: Array<{ time: number; balance: number }>; initial: number }) {
  if (points.length < 2) return null;
  const values = [initial, ...points.map((p) => p.balance)];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  const w = 320;
  const h = 86;
  const coords = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - 8 - ((v - min) / span) * (h - 16);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const positive = values[values.length - 1] >= initial;
  const baseY = h - 8 - ((initial - min) / span) * (h - 16);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="mt-2.5 h-22 w-full rounded-xl bg-slate-950/70 p-1">
      <line x1="0" y1={baseY} x2={w} y2={baseY} stroke="rgba(148,163,184,0.25)" strokeDasharray="4 4" />
      <polyline
        fill="none"
        stroke={positive ? '#14F1C6' : '#F43F5E'}
        strokeWidth="2.2"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={coords}
      />
    </svg>
  );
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
  const brierQuality =
    summary.avgBrier <= 0.19
      ? 'عالی'
      : summary.avgBrier <= 0.23
        ? 'خوب'
        : summary.avgBrier <= 0.25
          ? 'اولیه'
          : 'نیاز به آموزش';

  return (
    <div className="space-y-4">
      {/* Brain Overview */}
      <section className="glass-card relative overflow-hidden rounded-2xl p-4">
        <div className="pointer-events-none absolute -left-12 -top-12 h-36 w-36 rounded-full bg-violet-500/15 blur-3xl" />
        <div className="relative flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold text-violet-300">
              <Brain className="h-4 w-4" />
              موتور یادگیری آنلاین (Self-Learning AI)
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              پس از هر معامله بسته‌شده، وزن ۹ ماژول تحلیل در همان رژیم بازار با الگوریتم Multiplicative Weights + کالیبراسیون لجستیک اصلاح می‌شود.
            </div>
          </div>
          <div className="shrink-0 rounded-xl bg-violet-500/20 px-3 py-1.5 text-center">
            <div className="text-[9px] text-violet-200">نسل مدل</div>
            <div className="ltr-num text-base font-black text-white">v{brain.generation}</div>
          </div>
        </div>

        <div className="relative mt-4 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-slate-900/80 p-2">
            <div className="text-[10px] text-slate-400">معاملات آموخته‌شده</div>
            <div className="ltr-num mt-0.5 text-sm font-bold text-white">{brain.totalLearned}</div>
          </div>
          <div className="rounded-xl bg-slate-900/80 p-2">
            <div className="text-[10px] text-slate-400">نرخ برد</div>
            <div className="ltr-num mt-0.5 text-sm font-bold text-emerald-300">
              {summary.decided > 0 ? `${summary.winRatePct.toFixed(1)}%` : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-slate-900/80 p-2">
            <div className="text-[10px] text-slate-400">امید ریاضی (R)</div>
            <div
              className={`ltr-num mt-0.5 text-sm font-bold ${
                summary.expectancyR >= 0 ? 'text-teal-300' : 'text-rose-300'
              }`}
            >
              {formatR(summary.expectancyR)}
            </div>
          </div>
          <div className="rounded-xl bg-slate-900/80 p-2">
            <div className="text-[10px] text-slate-400">امتیاز Brier</div>
            <div className="ltr-num mt-0.5 text-xs font-bold text-sky-300">
              {summary.avgBrier.toFixed(3)} <span className="text-[9px] text-slate-400">({brierQuality})</span>
            </div>
          </div>
          <div className="rounded-xl bg-slate-900/80 p-2">
            <div className="text-[10px] text-slate-400">ضریب SL (ATR)</div>
            <div className="ltr-num mt-0.5 text-sm font-bold text-amber-300">{brain.slAtrMultiplier.toFixed(2)}x</div>
          </div>
          <div className="rounded-xl bg-slate-900/80 p-2">
            <div className="text-[10px] text-slate-400">فیلتر تطبیقی</div>
            <div className="ltr-num mt-0.5 text-sm font-bold text-violet-300">
              +{brain.adaptiveConfidenceBoost}%
            </div>
          </div>
        </div>
      </section>

      {/* Walk-Forward Backtest & Auto-Train */}
      <section className="glass-card rounded-2xl p-4">
        <div className="flex items-center gap-1.5 text-xs font-bold text-teal-300">
          <Cpu className="h-4 w-4" />
          بک‌تست Walk-Forward و آموزش سریع (بدون نگاه به آینده)
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          روی کندل‌های تاریخی ارزهای واچ‌لیست، هوش مصنوعی را کندل به کندل آزمایش کنید. در حالت «آموزش»، وزن‌ها پس از هر معامله بسته‌شده به‌طور واقعی آپدیت می‌شوند.
        </p>

        <div className="mt-3 flex gap-2">
          <button
            onClick={() => onRunBacktest(true)}
            disabled={isBacktesting}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-violet-500 py-2.5 text-xs font-extrabold text-white transition active:scale-[0.99] disabled:opacity-60"
          >
            <PlayCircle className={`h-4 w-4 ${isBacktesting ? 'animate-spin' : ''}`} />
            {isBacktesting ? 'در حال اجرا...' : 'اجرای بک‌تست + آموزش AI'}
          </button>
          <button
            onClick={() => onRunBacktest(false)}
            disabled={isBacktesting}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-semibold text-slate-200 disabled:opacity-60"
          >
            فقط تست
          </button>
        </div>

        {backtestReport && (
          <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900/75 p-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-white">
                نتیجه روی {backtestReport.symbols.length} ارز ({backtestReport.timeframe})
              </span>
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                  backtestReport.learnedApplied
                    ? 'bg-violet-500/20 text-violet-200'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {backtestReport.learnedApplied ? 'وزن‌ها آپدیت شد ✓' : 'بدون تغییر وزن'}
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-center text-[10px]">
              <div className="rounded-lg bg-slate-950/70 p-1.5">
                <div className="text-slate-500">تعداد ترید</div>
                <div className="ltr-num font-bold text-white">{backtestReport.totalTrades}</div>
              </div>
              <div className="rounded-lg bg-slate-950/70 p-1.5">
                <div className="text-slate-500">نرخ برد</div>
                <div className="ltr-num font-bold text-emerald-300">{backtestReport.winRatePct}%</div>
              </div>
              <div className="rounded-lg bg-slate-950/70 p-1.5">
                <div className="text-slate-500">بازده کل</div>
                <div
                  className={`ltr-num font-bold ${
                    backtestReport.totalReturnPct >= 0 ? 'text-teal-300' : 'text-rose-300'
                  }`}
                >
                  {formatPct(backtestReport.totalReturnPct)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/70 p-1.5">
                <div className="text-slate-500">افت سرمایه</div>
                <div className="ltr-num font-bold text-rose-300">-{backtestReport.maxDrawdownPct}%</div>
              </div>
            </div>
            <MiniEquityChart points={backtestReport.equityCurve} initial={backtestReport.initialBalance} />
            <div className="mt-1.5 flex justify-between text-[10px] text-slate-400">
              <span>
                پرافیت‌فکتور: <strong className="ltr-num text-slate-200">{backtestReport.profitFactor}</strong>
              </span>
              <span>
                موجودی نهایی:{' '}
                <strong className="ltr-num text-slate-200">{formatUsdt(backtestReport.finalBalance)}</strong>
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Learned Weights per Market Regime */}
      <section className="glass-card rounded-2xl p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <Sliders className="h-4 w-4 text-sky-400" />
            وزن‌های یادگرفته‌شده در هر رژیم بازار
          </h2>
        </div>

        <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto pb-0.5">
          {ALL_REGIMES.map((r) => (
            <button
              key={r}
              onClick={() => setSelectedRegime(r)}
              className={`shrink-0 rounded-xl px-2.5 py-1.5 text-[10px] font-bold transition ${
                selectedRegime === r ? 'bg-sky-400 text-slate-950' : 'bg-slate-900 text-slate-300'
              }`}
            >
              {REGIME_LABEL_FA[r]}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          {ALL_FACTORS.map((f) => {
            const w = brain.weights[selectedRegime][f];
            const base = BASE_WEIGHTS[selectedRegime][f];
            const diff = w - base;
            const st = brain.factorStats[f];
            const acc = st.wins + st.losses > 0 ? Math.round((st.wins / (st.wins + st.losses)) * 100) : null;
            const barPct = Math.min(100, (w / 2.2) * 100);
            return (
              <div key={f} className="rounded-xl bg-slate-900/75 p-2.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100">{FACTOR_META[f].labelFa}</span>
                  <div className="flex items-center gap-2">
                    {acc !== null && (
                      <span className="ltr-num text-[10px] text-slate-400">دقت {acc}%</span>
                    )}
                    <span className="ltr-num font-bold text-white">{w.toFixed(2)}</span>
                    {Math.abs(diff) >= 0.01 && (
                      <span
                        className={`ltr-num text-[10px] font-semibold ${
                          diff > 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        ({diff > 0 ? '+' : ''}
                        {diff.toFixed(2)})
                      </span>
                    )}
                  </div>
                </div>
                <div dir="ltr" className="relative mt-1.5 h-1.5 w-full rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      diff > 0.02 ? 'bg-emerald-400' : diff < -0.02 ? 'bg-rose-400' : 'bg-sky-400'
                    }`}
                    style={{ width: `${barPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Mistake Journal / Lessons */}
      <section className="glass-card rounded-2xl p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <BookOpen className="h-4 w-4 text-violet-400" />
            دفترچه درس‌ها و اصلاح خطاهای AI ({brain.lessons.length})
          </h2>
          {confirmReset ? (
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  onResetBrain();
                  setConfirmReset(false);
                }}
                className="rounded-lg bg-rose-500 px-2 py-1 text-[10px] font-bold text-white"
              >
                تأیید ریست
              </button>
              <button
                onClick={() => setConfirmReset(false)}
                className="rounded-lg bg-slate-800 px-2 py-1 text-[10px] text-slate-300"
              >
                لغو
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1 text-[10px] text-slate-400 hover:text-rose-300"
            >
              <RotateCcw className="h-3 w-3" />
              بازنشانی
            </button>
          )}
        </div>

        {brain.lessons.length === 0 ? (
          <div className="rounded-xl bg-slate-900/60 p-4 text-center text-[11px] text-slate-400">
            هنوز درسی ثبت نشده. وقتی اولین معامله بسته شود یا «بک‌تست + آموزش AI» را اجرا کنید، تحلیل خطاها و تغییرات وزن اینجا نمایش داده می‌شود.
          </div>
        ) : (
          <div className="max-h-96 space-y-2.5 overflow-y-auto">
            {brain.lessons.slice(0, 20).map((lsn) => (
              <div
                key={lsn.id}
                className={`rounded-xl border p-3 text-[11px] ${
                  lsn.outcome === 'WIN'
                    ? 'border-emerald-500/20 bg-emerald-500/5'
                    : lsn.outcome === 'LOSS'
                      ? 'border-rose-500/20 bg-rose-500/5'
                      : 'border-slate-800 bg-slate-900/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-bold text-slate-100">{lsn.headlineFa}</div>
                  <span className="shrink-0 text-[9px] text-slate-400">{formatTimeAgoFa(lsn.createdAt)}</span>
                </div>
                <p className="mt-1 leading-relaxed text-slate-300">{lsn.diagnosisFa}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {lsn.adjustmentsFa.map((adj, i) => (
                    <span key={i} className="rounded-md bg-slate-900/90 px-2 py-0.5 text-[9px] text-slate-200">
                      {adj}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
