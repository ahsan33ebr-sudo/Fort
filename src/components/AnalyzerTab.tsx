import { useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Layers,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  COIN_NAME_FA,
  PROVIDER_LABEL,
  type AnalysisResult,
  type AppSettings,
  type Candle,
  type FactorFamily,
  type SignalGrade,
  type TickerInfo,
  type Timeframe,
} from '../types/trading';
import { formatPct, formatPrice, shortSymbol } from '../utils/format';
import { CandlestickChart } from './CandlestickChart';

interface AnalyzerTabProps {
  symbol: string;
  watchlist: string[];
  timeframe: Timeframe;
  candles: Candle[];
  ticker: TickerInfo | undefined;
  analysis: AnalysisResult | null;
  priceError?: string;
  settings: AppSettings;
  isScanning: boolean;
  hasOpenPosition: boolean;
  onChangeSymbol: (sym: string) => void;
  onChangeTimeframe: (tf: Timeframe) => void;
  onRefresh: () => void;
  onOpenTrade: (analysis: AnalysisResult, sideOverride?: 'LONG' | 'SHORT') => void;
}

const TIMEFRAMES: Timeframe[] = ['5m', '15m', '1h', '4h'];

const FAMILY_BADGE: Record<FactorFamily, { label: string; cls: string }> = {
  trend: { label: 'روند', cls: 'bg-sky-500/15 text-sky-300' },
  momentum: { label: 'مومنتوم', cls: 'bg-violet-500/15 text-violet-300' },
  structure: { label: 'ساختار', cls: 'bg-amber-500/15 text-amber-300' },
  flow: { label: 'حجم/دفتر', cls: 'bg-teal-500/15 text-teal-300' },
  quant: { label: 'کوانت APEX', cls: 'bg-fuchsia-500/15 text-fuchsia-300' },
};

const GRADE_STYLE: Record<SignalGrade, string> = {
  'A+': 'bg-teal-400/20 text-teal-200 ring-1 ring-teal-400/40',
  A: 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/30',
  B: 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/30',
  C: 'bg-slate-800 text-slate-300',
};

export function AnalyzerTab({
  symbol,
  watchlist,
  timeframe,
  candles,
  ticker,
  analysis,
  priceError,
  settings,
  isScanning,
  hasOpenPosition,
  onChangeSymbol,
  onChangeTimeframe,
  onRefresh,
  onOpenTrade,
}: AnalyzerTabProps) {
  const [showEma, setShowEma] = useState(true);
  const [showBb, setShowBb] = useState(false);
  const [showLevels, setShowLevels] = useState(true);

  const up = (ticker?.change24hPct ?? 0) >= 0;
  const candidateSide: 'LONG' | 'SHORT' = analysis
    ? analysis.side !== 'NEUTRAL'
      ? analysis.side
      : analysis.candidateSide
    : 'LONG';

  return (
    <div className="space-y-4">
      {/* Coin Selector Row */}
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        {watchlist.map((sym) => {
          const active = sym === symbol;
          return (
            <button
              key={sym}
              onClick={() => onChangeSymbol(sym)}
              className={`ltr-num shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                active
                  ? 'bg-teal-400 text-slate-950 shadow-sm shadow-teal-400/20'
                  : 'border border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
              }`}
            >
              {shortSymbol(sym)}
            </button>
          );
        })}
      </div>

      {/* Price Header + Timeframe */}
      <section className="glass-card rounded-2xl p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="ltr-num text-lg font-extrabold text-white">{symbol}</h1>
              <span className="text-xs text-slate-400">{COIN_NAME_FA[symbol] ?? ''}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="ltr-num text-xl font-black text-slate-50">
                {ticker ? `$${formatPrice(ticker.price)}` : '—'}
              </span>
              {ticker && (
                <>
                  <span
                    className={`ltr-num rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                      up ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {formatPct(ticker.change24hPct)}
                  </span>
                  <span className="ltr-num rounded-md bg-slate-800/90 px-1.5 py-0.5 text-[10px] text-slate-300">
                    {PROVIDER_LABEL[ticker.source]} · {ticker.marketTypeUsed === 'futures' ? 'Futures' : 'Spot'}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                onClick={() => onChangeTimeframe(tf)}
                className={`ltr-num rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                  tf === timeframe
                    ? 'bg-slate-700 text-teal-300'
                    : 'bg-slate-900/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {tf}
              </button>
            ))}
            <button
              onClick={onRefresh}
              disabled={isScanning}
              className="mr-1 rounded-lg bg-slate-900 p-1.5 text-slate-300"
              aria-label="بروزرسانی نمودار"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Chart or Error */}
        <div className="mt-3">
          {candles.length === 0 && priceError ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-center text-xs text-rose-100">
              <div>{priceError}</div>
              <button
                onClick={onRefresh}
                className="mt-3 rounded-xl bg-rose-500 px-4 py-1.5 text-xs font-bold text-white"
              >
                تلاش مجدد برای دریافت قیمت واقعی
              </button>
            </div>
          ) : (
            <CandlestickChart
              candles={candles}
              analysis={analysis}
              showEma={showEma}
              showBb={showBb}
              showLevels={showLevels}
              height={290}
            />
          )}
        </div>

        {/* Overlay toggles */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setShowEma((v) => !v)}
              className={`rounded-lg px-2 py-1 font-medium ${
                showEma ? 'bg-sky-500/20 text-sky-300' : 'bg-slate-900 text-slate-400'
              }`}
            >
              EMA 20/50/200
            </button>
            <button
              onClick={() => setShowBb((v) => !v)}
              className={`rounded-lg px-2 py-1 font-medium ${
                showBb ? 'bg-teal-500/20 text-teal-300' : 'bg-slate-900 text-slate-400'
              }`}
            >
              بولینگر
            </button>
            <button
              onClick={() => setShowLevels((v) => !v)}
              className={`rounded-lg px-2 py-1 font-medium ${
                showLevels ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-900 text-slate-400'
              }`}
            >
              خطوط SL/TP
            </button>
          </div>
          {analysis && (
            <span className="text-[10px] text-slate-400">
              تایم‌ها: <span className="ltr-num text-slate-200">{analysis.timeframe} / {analysis.higherTimeframe} / {analysis.macroTimeframe}</span>
            </span>
          )}
        </div>
      </section>

      {analysis && (
        <>
          {/* AI Verdict & Entry/SL/TP Card */}
          <section className="glass-card rounded-2xl p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-teal-400" />
                  <span className="text-xs font-bold text-slate-200">موتور ۱۶ فکتوره APEX · ۳ تایم‌فریم</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className={`ltr-num rounded-lg px-2 py-1 text-xs font-black ${GRADE_STYLE[analysis.grade]}`}>
                    گرید {analysis.grade}
                  </span>
                  <span
                    className={`rounded-xl px-3 py-1 text-xs font-extrabold ${
                      analysis.side === 'LONG'
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                        : analysis.side === 'SHORT'
                          ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                          : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
                    }`}
                  >
                    {analysis.side === 'LONG'
                      ? 'سیگنال خرید (LONG)'
                      : analysis.side === 'SHORT'
                        ? 'سیگنال فروش (SHORT)'
                        : 'خنثی · انتظار'}
                  </span>
                  <span className="rounded-lg bg-slate-800/90 px-2 py-1 text-[10px] text-slate-200">
                    {analysis.regimeLabelFa}
                  </span>
                  <span className="rounded-lg bg-slate-800/90 px-2 py-1 text-[10px] text-slate-300">
                    {analysis.familiesAgreed}/5 خانواده
                  </span>
                </div>
              </div>

              <div className="shrink-0 text-left">
                <div className="text-[10px] text-slate-400">اطمینان AI</div>
                <div className="ltr-num text-2xl font-black text-teal-300">{analysis.confidence}%</div>
                <div className="text-[10px] text-slate-400">اجماع: {analysis.consensusPct}%</div>
              </div>
            </div>

            {/* Special Signal Highlights */}
            {(analysis.sweepFa || analysis.fibZoneFa || analysis.divergenceFa || analysis.indicators.squeezeOn) && (
              <div className="mt-3 flex flex-wrap gap-1.5 text-[10px]">
                {analysis.sweepFa && (
                  <span className="rounded-lg bg-amber-500/15 px-2 py-1 font-semibold text-amber-200">
                    ⚡ {analysis.sweepFa}
                  </span>
                )}
                {analysis.fibZoneFa && (
                  <span className="rounded-lg bg-violet-500/15 px-2 py-1 font-semibold text-violet-200">
                    📐 {analysis.fibZoneFa}
                  </span>
                )}
                {analysis.divergenceFa && (
                  <span className="rounded-lg bg-sky-500/15 px-2 py-1 font-semibold text-sky-200">
                    🔀 {analysis.divergenceFa}
                  </span>
                )}
                {analysis.indicators.squeezeOn && (
                  <span className="rounded-lg bg-teal-500/15 px-2 py-1 font-semibold text-teal-200">
                    🔥 TTM Squeeze فعال
                  </span>
                )}
              </div>
            )}

            {/* Entry / SL / TP grid */}
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="rounded-xl bg-slate-900/80 p-2.5">
                <div className="text-[10px] text-slate-400">نقطه ورود</div>
                <div className="ltr-num mt-0.5 text-xs font-bold text-sky-300">{formatPrice(analysis.entry)}</div>
              </div>
              <div className="rounded-xl bg-slate-900/80 p-2.5">
                <div className="text-[10px] text-slate-400">حد ضرر SL ({analysis.slDistancePct}%)</div>
                <div className="ltr-num mt-0.5 text-xs font-bold text-rose-300">{formatPrice(analysis.stopLoss)}</div>
              </div>
              <div className="rounded-xl bg-slate-900/80 p-2.5">
                <div className="text-[10px] text-slate-400">TP1 (1:{analysis.riskRewardTP1})</div>
                <div className="ltr-num mt-0.5 text-xs font-bold text-emerald-300">
                  {formatPrice(analysis.takeProfits[0])}
                </div>
              </div>
              <div className="rounded-xl bg-slate-900/80 p-2.5">
                <div className="text-[10px] text-slate-400">TP2 (1:{analysis.riskRewardTP2})</div>
                <div className="ltr-num mt-0.5 text-xs font-bold text-emerald-200">
                  {formatPrice(analysis.takeProfits[1])}
                </div>
              </div>
              <div className="col-span-2 rounded-xl bg-slate-900/80 p-2.5 sm:col-span-1">
                <div className="text-[10px] text-slate-400">TP3 (1:{analysis.riskRewardTP3})</div>
                <div className="ltr-num mt-0.5 text-xs font-bold text-teal-300">
                  {formatPrice(analysis.takeProfits[2])}
                </div>
              </div>
            </div>

            {/* Filter Blocks (why NEUTRAL was blocked) */}
            {analysis.side === 'NEUTRAL' && analysis.filterReasonsFa.length > 0 && (
              <div className="mt-3 rounded-xl border border-rose-500/20 bg-rose-500/10 p-2.5 text-[11px] text-rose-200">
                <div className="mb-1 flex items-center gap-1 font-bold text-rose-100">
                  <Ban className="h-3.5 w-3.5" />
                  دلیل مسدود شدن سیگنال (حفاظت از سرمایه):
                </div>
                {analysis.filterReasonsFa.map((fr, i) => (
                  <div key={i}>• {fr}</div>
                ))}
              </div>
            )}

            {/* Reasons & Warnings */}
            <div className="mt-3 space-y-1.5 text-[11px]">
              {analysis.reasonsFa.map((r, i) => (
                <div key={i} className="flex items-start gap-1.5 text-emerald-200/90">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>{r}</span>
                </div>
              ))}
              {analysis.warningsFa.map((w, i) => (
                <div key={i} className="flex items-start gap-1.5 text-amber-200/90">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>{w}</span>
                </div>
              ))}
            </div>

            {/* Trade Execute Button */}
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => onOpenTrade(analysis, candidateSide)}
                disabled={hasOpenPosition}
                className={`flex-1 rounded-xl py-2.5 text-xs font-extrabold transition active:scale-[0.99] disabled:opacity-50 ${
                  candidateSide === 'LONG'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-rose-500 text-white'
                }`}
              >
                {hasOpenPosition
                  ? 'معامله باز روی این ارز فعال است'
                  : analysis.side === 'NEUTRAL'
                    ? `باز کردن دستی ${candidateSide} (خارج از فیلتر AI)`
                    : settings.executionMode === 'paper'
                      ? `باز کردن ${analysis.side} در دمو + پایش SL/TP`
                      : `ارسال ${analysis.side} به ${settings.exchange.toUpperCase()}`}
              </button>
            </div>
          </section>

          {/* Fort APEX Physics, Microstructure & Cross-Asset Panel */}
          {analysis.apex && (
            <section className="glass-card rounded-2xl border border-fuchsia-500/20 p-4">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-extrabold text-fuchsia-200">
                    رادار رفتارشناسی Fort APEX (فیزیک بازار و ریزساختار)
                  </h2>
                  <div className="text-[10px] text-slate-400">
                    {analysis.apex.archetypeLabelFa} · {analysis.apex.sessionLabelFa}
                  </div>
                </div>
                <span className="ltr-num rounded-xl bg-fuchsia-500/15 px-2.5 py-1 text-[10px] font-black text-fuchsia-200">
                  پیش‌بینی‌پذیری: {analysis.apex.predictabilityPct}%
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
                <div className="rounded-xl bg-slate-900/80 p-2">
                  <div className="text-[9px] text-slate-400">نمای هرست (Hurst)</div>
                  <div className="ltr-num text-xs font-bold text-white">{analysis.apex.hurst.toFixed(2)}</div>
                  <div className="text-[8px] text-slate-400">
                    {analysis.apex.hurst >= 0.55 ? 'رونددار' : analysis.apex.hurst <= 0.45 ? 'بازگشتی' : 'تصادفی'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900/80 p-2">
                  <div className="text-[9px] text-slate-400">آنتروپی (PE)</div>
                  <div className="ltr-num text-xs font-bold text-white">{analysis.apex.entropy.toFixed(2)}</div>
                  <div className="text-[8px] text-slate-400">
                    {analysis.apex.entropy >= 0.92 ? 'نویز بالا' : analysis.apex.entropy <= 0.78 ? 'منظم' : 'متوسط'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900/80 p-2">
                  <div className="text-[9px] text-slate-400">چاپی‌نس (CHOP)</div>
                  <div className="ltr-num text-xs font-bold text-white">{analysis.apex.choppiness.toFixed(0)}</div>
                  <div className="text-[8px] text-slate-400">
                    ER {analysis.apex.efficiencyRatio.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900/80 p-2">
                  <div className="text-[9px] text-slate-400">نوسان Garman-Klass</div>
                  <div className="ltr-num text-xs font-bold text-sky-300">{analysis.apex.garmanKlassVolPct.toFixed(2)}%</div>
                  <div className="ltr-num text-[8px] text-slate-400">نسبت: {analysis.apex.volRatio}x</div>
                </div>
                <div className="rounded-xl bg-slate-900/80 p-2">
                  <div className="text-[9px] text-slate-400">دفتر سفارش (OBI)</div>
                  <div
                    className={`ltr-num text-xs font-bold ${
                      (analysis.apex.orderBook?.weightedObi ?? 0) >= 0 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {analysis.apex.orderBook
                      ? `${analysis.apex.orderBook.weightedObi >= 0 ? '+' : ''}${(analysis.apex.orderBook.weightedObi * 100).toFixed(0)}%`
                      : `VPIN ${(analysis.apex.vpin * 100).toFixed(0)}%`}
                  </div>
                  <div className="ltr-num text-[8px] text-slate-400">
                    {analysis.apex.orderBook ? `${analysis.apex.orderBook.spreadBps.toFixed(1)} bps` : 'تخمینی'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900/80 p-2">
                  <div className="text-[9px] text-slate-400">مشتقات / L/S</div>
                  <div className="ltr-num text-xs font-bold text-amber-200">
                    {analysis.apex.derivatives?.oiChangePct !== undefined
                      ? `OI ${analysis.apex.derivatives.oiChangePct >= 0 ? '+' : ''}${analysis.apex.derivatives.oiChangePct.toFixed(1)}%`
                      : '—'}
                  </div>
                  <div className="ltr-num text-[8px] text-slate-400">
                    {analysis.apex.derivatives?.longShortRatio ? `L/S ${analysis.apex.derivatives.longShortRatio.toFixed(2)}` : '—'}
                  </div>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5 text-[9px] text-slate-300">
                <span className="rounded-lg bg-slate-900 px-2 py-0.5">
                  ماتریس OI: <strong className="text-white">{analysis.apex.futuresQuadrantFa}</strong>
                </span>
                {analysis.apex.crossAsset?.ready && (
                  <span className="ltr-num rounded-lg bg-slate-900 px-2 py-0.5">
                    BTC β↑{analysis.apex.crossAsset.btcBetaUp} / β↓{analysis.apex.crossAsset.btcBetaDown} · α {analysis.apex.crossAsset.idiosyncraticAlphaPct >= 0 ? '+' : ''}{analysis.apex.crossAsset.idiosyncraticAlphaPct}%
                  </span>
                )}
                <span className="ltr-num rounded-lg bg-slate-900 px-2 py-0.5">
                  Z={analysis.apex.zScore} · Skew={analysis.apex.skewness}
                </span>
              </div>
            </section>
          )}

          {/* 16-Factor Weighted Breakdown */}
          <section className="glass-card rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <Layers className="h-4 w-4 text-violet-400" />
                ریزامتیاز ۱۶ ماژول تحلیل APEX (با وزن‌های یادگرفته‌شده)
              </h2>
              <span className="ltr-num text-[11px] text-slate-400">
                Score: {analysis.rawScore > 0 ? '+' : ''}
                {analysis.rawScore.toFixed(2)}
              </span>
            </div>

            <div className="space-y-2.5">
              {analysis.factors.map((f) => {
                const pct = Math.min(100, Math.abs(f.score) * 100);
                const bullish = f.score >= 0;
                const fam = FAMILY_BADGE[f.family];
                return (
                  <div key={f.id} className="rounded-xl bg-slate-900/70 p-2.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${fam.cls}`}>
                          {fam.label}
                        </span>
                        <span className="truncate font-semibold text-slate-100">{f.labelFa}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="ltr-num rounded-md bg-slate-800 px-1.5 py-0.5 text-[9px] text-slate-300">
                          {f.metric}
                        </span>
                        <span className="ltr-num rounded-md bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-violet-300">
                          w:{f.weight.toFixed(2)}
                        </span>
                        <span
                          className={`ltr-num w-9 text-left text-[11px] font-bold ${
                            bullish ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {f.score > 0 ? '+' : ''}
                          {f.score.toFixed(2)}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1 text-[10px] text-slate-400">{f.summaryFa}</div>
                    <div dir="ltr" className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div className="flex w-1/2 justify-end">
                        {!bullish && (
                          <div className="h-full rounded-l-full bg-rose-500" style={{ width: `${pct}%` }} />
                        )}
                      </div>
                      <div className="w-px bg-slate-600" />
                      <div className="flex w-1/2 justify-start">
                        {bullish && (
                          <div className="h-full rounded-r-full bg-emerald-400" style={{ width: `${pct}%` }} />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Compact Technical Indicator Matrix */}
          <section className="glass-card rounded-2xl p-4">
            <h2 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <ShieldCheck className="h-4 w-4 text-sky-400" />
              مقادیر دقیق اندیکاتورها
            </h2>
            <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
              {[
                { k: 'RSI (14)', v: analysis.indicators.rsi14.toFixed(1) },
                { k: 'Stoch RSI', v: analysis.indicators.stochK.toFixed(1) },
                { k: 'ADX (14)', v: analysis.indicators.adx14.toFixed(1) },
                { k: 'ATR %', v: `${analysis.indicators.atrPct.toFixed(2)}%` },
                { k: 'MFI (14)', v: analysis.indicators.mfi14.toFixed(1) },
                { k: 'CVD شیب', v: `${analysis.indicators.cvdSlope >= 0 ? '+' : ''}${analysis.indicators.cvdSlope.toFixed(2)}` },
                { k: 'VWAP', v: formatPrice(analysis.indicators.vwap) },
                { k: 'POC حجم', v: formatPrice(analysis.indicators.pocPrice) },
                { k: 'Supertrend', v: analysis.indicators.supertrendDir === 1 ? 'صعودی ↑' : 'نزولی ↓' },
                { k: 'حجم نسبی', v: `${analysis.indicators.relativeVolume.toFixed(2)}x` },
                { k: 'TTM Squeeze', v: analysis.indicators.squeezeOn ? 'فشرده' : 'آزاد' },
                {
                  k: 'Funding Rate',
                  v:
                    analysis.indicators.fundingRate !== undefined
                      ? `${(analysis.indicators.fundingRate * 100).toFixed(4)}%`
                      : '—',
                },
              ].map((item) => (
                <div key={item.k} className="rounded-xl bg-slate-900/75 p-2">
                  <div className="text-[9px] text-slate-400">{item.k}</div>
                  <div className="ltr-num mt-0.5 truncate font-bold text-slate-100">{item.v}</div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
