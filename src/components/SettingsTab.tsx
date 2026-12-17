import { useState } from 'react';
import {
  CheckCircle2,
  Coins,
  KeyRound,
  Loader2,
  Plus,
  Shield,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import {
  PROVIDER_LABEL,
  type AppSettings,
  type ExchangeId,
  type MarketProviderId,
  type SignalGrade,
  type TradeExecutionSource,
} from '../types/trading';
import type { AddCoinOutcome } from '../App';

interface SettingsTabProps {
  settings: AppSettings;
  onUpdateSettings: (updater: (prev: AppSettings) => AppSettings) => void;
  onAddCoinVerified: (rawInput: string) => Promise<AddCoinOutcome>;
  onForceRescan: () => void;
}

const EXCHANGES: Array<{ id: ExchangeId; name: string; note: string }> = [
  { id: 'toobit', name: 'Toobit', note: 'اسپات و فیوچرز (api.toobit.com)' },
  { id: 'binance', name: 'Binance', note: 'اسپات و فیوچرز + تست‌نت' },
  { id: 'bybit', name: 'Bybit', note: 'V5 Unified (اسپات/لینیر) + تست‌نت' },
];

const DATA_MODES: Array<{ id: 'auto' | MarketProviderId | 'simulated'; label: string }> = [
  { id: 'auto', label: 'خودکار (صرافی منتخب + ۶ کمکی)' },
  { id: 'toobit', label: PROVIDER_LABEL.toobit },
  { id: 'bybit', label: PROVIDER_LABEL.bybit },
  { id: 'binance', label: PROVIDER_LABEL.binance },
  { id: 'okx', label: PROVIDER_LABEL.okx },
  { id: 'kucoin', label: PROVIDER_LABEL.kucoin },
  { id: 'mexc', label: PROVIDER_LABEL.mexc },
  { id: 'simulated', label: 'شبیه‌سازی آفلاین (تست)' },
];

const GRADE_OPTIONS: Array<{ id: SignalGrade; label: string; desc: string }> = [
  { id: 'A+', label: 'فقط A+', desc: 'بسیار سخت‌گیرانه' },
  { id: 'A', label: 'A و A+', desc: 'پیشنهادی' },
  { id: 'B', label: 'B به بالا', desc: 'سیگنال بیشتر' },
  { id: 'C', label: 'همه (از C)', desc: 'شامل امتیاز پایین' },
];

const SOURCE_OPTIONS: Array<{ id: TradeExecutionSource; label: string; desc: string }> = [
  { id: 'ai_only', label: 'فقط ربات AI', desc: 'صرفاً سیگنال‌های Fort AI' },
  { id: 'channel_only', label: 'فقط کانال‌ها', desc: 'صرفاً بله / تلگرام / اعلان' },
  { id: 'both', label: 'هر دو با هم', desc: 'هم ربات هم کانال‌ها' },
  { id: 'off', label: 'خاموش (دستی)', desc: 'بدون باز کردن خودکار' },
];

export function SettingsTab({
  settings,
  onUpdateSettings,
  onAddCoinVerified,
  onForceRescan,
}: SettingsTabProps) {
  const [newCoin, setNewCoin] = useState('');
  const [addingCoin, setAddingCoin] = useState(false);
  const [addFeedback, setAddFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [confirmLive, setConfirmLive] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const activeCred = settings.credentials[settings.exchange];

  const updateCred = (patch: Partial<typeof activeCred>) => {
    onUpdateSettings((prev) => ({
      ...prev,
      credentials: {
        ...prev.credentials,
        [prev.exchange]: { ...prev.credentials[prev.exchange], ...patch },
      },
    }));
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  const addCoin = async () => {
    if (!newCoin.trim() || addingCoin) return;
    setAddingCoin(true);
    setAddFeedback(null);
    try {
      const res = await onAddCoinVerified(newCoin);
      setAddFeedback({ ok: res.ok, msg: res.messageFa });
      if (res.ok) setNewCoin('');
    } finally {
      setAddingCoin(false);
    }
  };

  const removeCoin = (sym: string) => {
    onUpdateSettings((prev) => ({
      ...prev,
      watchlist: prev.watchlist.length > 1 ? prev.watchlist.filter((s) => s !== sym) : prev.watchlist,
    }));
  };

  return (
    <div className="space-y-4">
      {/* Execution Mode: Paper vs Live */}
      <section className="glass-card rounded-2xl p-4">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-teal-400" />
          <h1 className="text-xs font-extrabold text-white">حالت اجرای معاملات</h1>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            onClick={() => {
              onUpdateSettings((prev) => ({ ...prev, executionMode: 'paper' }));
              setConfirmLive(false);
            }}
            className={`rounded-xl border p-3 text-right transition ${
              settings.executionMode === 'paper'
                ? 'border-teal-400 bg-teal-500/15'
                : 'border-slate-800 bg-slate-900/70'
            }`}
          >
            <div className="text-xs font-bold text-white">دمو / آزمایشی (Paper)</div>
            <div className="mt-0.5 text-[10px] text-slate-300">
              بدون ریسک مالی؛ قیمت زنده صرافی + پایش و یادگیری خودکار AI
            </div>
          </button>
          <button
            onClick={() => {
              if (settings.executionMode !== 'live') setConfirmLive(true);
            }}
            className={`rounded-xl border p-3 text-right transition ${
              settings.executionMode === 'live'
                ? 'border-rose-400 bg-rose-500/15'
                : 'border-slate-800 bg-slate-900/70'
            }`}
          >
            <div className="text-xs font-bold text-white">معامله واقعی (API)</div>
            <div className="mt-0.5 text-[10px] text-slate-300">
              ارسال سفارش واقعی به {settings.exchange.toUpperCase()} با SL/TP
            </div>
          </button>
        </div>

        {confirmLive && settings.executionMode !== 'live' && (
          <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-[11px] text-rose-100">
            <p className="font-bold">هشدار قبل از فعال‌سازی ترید واقعی:</p>
            <p className="mt-1 leading-relaxed">
              سفارش‌ها با پول واقعی روی صرافی ثبت می‌شوند. برای ایمنی شما، هنگام ورود به حالت واقعی گزینه «باز کردن خودکار» موقتاً خاموش می‌شود تا خودتان دستی آن را فعال کنید. مطمئن شوید دسترسی <strong>Withdraw</strong> در API Key غیرفعال است.
            </p>
            <div className="mt-2 flex gap-2">
              <button
                onClick={() => {
                  onUpdateSettings((prev) => ({
                    ...prev,
                    executionMode: 'live',
                    liveTradeSource: 'off',
                    risk: {
                      ...prev.risk,
                      autoExecuteAiSignals: false,
                      autoExecuteChannelSignals: false,
                    },
                  }));
                  setConfirmLive(false);
                }}
                className="rounded-lg bg-rose-500 px-3 py-1.5 text-[11px] font-bold text-white"
              >
                می‌پذیرم و فعال شود
              </button>
              <button
                onClick={() => setConfirmLive(false)}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-[11px] text-slate-200"
              >
                انصراف
              </button>
            </div>
          </div>
        )}

        {settings.executionMode === 'paper' && (
          <div className="mt-3">
            <label className="text-[10px] text-slate-400">موجودی اولیه حساب دمو (USDT)</label>
            <input
              type="number"
              dir="ltr"
              min={100}
              step={100}
              value={settings.paperInitialBalance}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  paperInitialBalance: Math.max(100, Number(e.target.value) || 1000),
                }))
              }
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-white"
            />
          </div>
        )}

        {/* Trade Source Selector: separate for Demo & Live (Toobit/Binance/Bybit) */}
        <div className="mt-3.5 space-y-3 border-t border-slate-800/80 pt-3">
          <div>
            <div className="text-[11px] font-bold text-rose-200">
              وقتی به {settings.exchange.toUpperCase()} وصل است (حالت واقعی) کدام سیگنال‌ها باز شوند؟
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              {SOURCE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      liveTradeSource: opt.id,
                      risk:
                        prev.executionMode === 'live'
                          ? {
                              ...prev.risk,
                              autoExecuteAiSignals: opt.id === 'ai_only' || opt.id === 'both',
                              autoExecuteChannelSignals: opt.id === 'channel_only' || opt.id === 'both',
                            }
                          : prev.risk,
                    }))
                  }
                  className={`rounded-xl border p-2 text-right transition ${
                    settings.liveTradeSource === opt.id
                      ? 'border-rose-400 bg-rose-500/15 text-rose-100'
                      : 'border-slate-800 bg-slate-900/70 text-slate-400'
                  }`}
                >
                  <div className="text-[11px] font-extrabold">{opt.label}</div>
                  <div className="text-[9px] opacity-80">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-bold text-teal-200">
              در حالت دمو (Paper) کدام سیگنال‌ها خودکار باز شوند؟
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              {SOURCE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      paperTradeSource: opt.id,
                      risk:
                        prev.executionMode === 'paper'
                          ? {
                              ...prev.risk,
                              autoExecuteAiSignals: opt.id === 'ai_only' || opt.id === 'both',
                              autoExecuteChannelSignals: opt.id === 'channel_only' || opt.id === 'both',
                            }
                          : prev.risk,
                    }))
                  }
                  className={`rounded-xl border p-2 text-right transition ${
                    settings.paperTradeSource === opt.id
                      ? 'border-teal-400 bg-teal-500/15 text-teal-100'
                      : 'border-slate-800 bg-slate-900/70 text-slate-400'
                  }`}
                >
                  <div className="text-[11px] font-extrabold">{opt.label}</div>
                  <div className="text-[9px] opacity-80">{opt.desc}</div>
                </button>
              ))}
            </div>
            <div className="mt-1 text-[9px] text-slate-400">
              نتیجه معاملات کانال‌ها هرگز با موجودی و آمار Fort AI قاطی نمی‌شود و جداگانه مقایسه می‌شود.
            </div>
          </div>
        </div>
      </section>

      {/* Exchange & API Keys */}
      <section className="glass-card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-amber-400" />
            <h2 className="text-xs font-bold text-slate-200">اتصال صرافی و کلید API</h2>
          </div>
          {savedToast && (
            <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              ذخیره شد
            </span>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {EXCHANGES.map((ex) => (
            <button
              key={ex.id}
              onClick={() => {
                onUpdateSettings((prev) => ({ ...prev, exchange: ex.id }));
                onForceRescan();
              }}
              className={`rounded-xl border px-2 py-2 text-center text-xs font-bold transition ${
                settings.exchange === ex.id
                  ? 'border-teal-400 bg-teal-500/15 text-teal-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              {ex.name}
            </button>
          ))}
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          {(['futures', 'spot'] as const).map((mt) => (
            <button
              key={mt}
              onClick={() => {
                onUpdateSettings((prev) => ({ ...prev, marketType: mt }));
                onForceRescan();
              }}
              className={`rounded-lg py-1.5 text-[11px] font-bold ${
                settings.marketType === mt
                  ? 'bg-slate-700 text-white'
                  : 'bg-slate-900 text-slate-400'
              }`}
            >
              {mt === 'futures' ? 'فیوچرز (اهرم + لانگ/شورت)' : 'اسپات (فقط خرید)'}
            </button>
          ))}
        </div>

        <p className="mt-1.5 text-[10px] text-slate-400">
          در حالت دریافت قیمت «خودکار»، ابتدا مستقیم از <strong>{settings.exchange.toUpperCase()}</strong> ({settings.marketType === 'futures' ? 'فیوچرز' : 'اسپات'}) قیمت گرفته می‌شود تا قیمت دقیقاً با صرافی شما یکسان باشد.
        </p>

        <div className="mt-3 space-y-2">
          <div>
            <label className="text-[10px] text-slate-400">API Key ({settings.exchange.toUpperCase()})</label>
            <input
              type="text"
              dir="ltr"
              value={activeCred.apiKey}
              onChange={(e) => updateCred({ apiKey: e.target.value })}
              placeholder="کلید API بدون دسترسی برداشت..."
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400">API Secret</label>
            <input
              type="password"
              dir="ltr"
              value={activeCred.apiSecret}
              onChange={(e) => updateCred({ apiSecret: e.target.value })}
              placeholder="کلید محرمانه (فقط روی گوشی شما ذخیره می‌شود)"
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-white"
            />
          </div>
          {settings.exchange !== 'toobit' && (
            <label className="flex items-center justify-between rounded-xl bg-slate-900/70 px-3 py-2 text-[11px]">
              <span className="text-slate-200">استفاده از سرور آزمایشی (Testnet)</span>
              <input
                type="checkbox"
                checked={activeCred.testnet}
                onChange={(e) => updateCred({ testnet: e.target.checked })}
                className="h-4 w-4 accent-teal-400"
              />
            </label>
          )}
        </div>
      </section>

      {/* Auto-Trade, Signal Grade & Risk Management */}
      <section className="glass-card rounded-2xl p-4">
        <h2 className="text-xs font-bold text-slate-200">مدیریت ریسک و کیفیت سیگنال‌ها</h2>

        {/* Signal Grade Filter */}
        <div className="mt-3">
          <div className="mb-1.5 text-[10px] text-slate-400">حداقل درجه کیفیت (Grade) برای صدور سیگنال</div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {GRADE_OPTIONS.map((g) => (
              <button
                key={g.id}
                onClick={() => {
                  onUpdateSettings((prev) => ({
                    ...prev,
                    risk: { ...prev.risk, minSignalGrade: g.id },
                  }));
                  onForceRescan();
                }}
                className={`rounded-xl border p-2 text-center transition ${
                  settings.risk.minSignalGrade === g.id
                    ? 'border-teal-400 bg-teal-500/15 text-teal-100'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400'
                }`}
              >
                <div className="ltr-num text-xs font-black">{g.label}</div>
                <div className="mt-0.5 text-[9px]">{g.desc}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5 text-[11px]">
          <label className="block">
            <span className="text-[10px] text-slate-400">ریسک هر معامله (% سرمایه)</span>
            <input
              type="number"
              dir="ltr"
              min={0.2}
              max={10}
              step={0.1}
              value={settings.risk.riskPerTradePct}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, riskPerTradePct: Number(e.target.value) || 1 },
                }))
              }
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">اهرم پیش‌فرض (Leverage)</span>
            <input
              type="number"
              dir="ltr"
              min={1}
              max={50}
              value={settings.risk.leverage}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, leverage: Math.min(50, Math.max(1, Number(e.target.value) || 3)) },
                }))
              }
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">حداکثر معامله همزمان (در حالت واقعی)</span>
            <input
              type="number"
              dir="ltr"
              min={1}
              max={15}
              value={settings.risk.maxOpenTrades}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, maxOpenTrades: Math.max(1, Number(e.target.value) || 3) },
                }))
              }
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">حداکثر ضرر روزانه % (حالت واقعی)</span>
            <input
              type="number"
              dir="ltr"
              min={1}
              max={25}
              value={settings.risk.maxDailyLossPct}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, maxDailyLossPct: Math.max(1, Number(e.target.value) || 4) },
                }))
              }
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">حداقل اطمینان AI (%)</span>
            <input
              type="number"
              dir="ltr"
              min={45}
              max={90}
              value={settings.risk.minConfidence}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, minConfidence: Math.min(90, Math.max(45, Number(e.target.value) || 62)) },
                }))
              }
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] text-slate-400">حداقل نسبت ریسک به ریوارد</span>
            <input
              type="number"
              dir="ltr"
              min={1}
              max={5}
              step={0.1}
              value={settings.risk.minRiskReward}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, minRiskReward: Number(e.target.value) || 1.6 },
                }))
              }
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-white"
            />
          </label>
        </div>

        <div className="mt-3 space-y-2">
          <label className="flex items-center justify-between gap-2 rounded-xl border border-teal-500/25 bg-teal-500/10 px-3 py-2 text-[11px]">
            <div>
              <div className="font-semibold text-teal-100">در حالت دمو همه سیگنال‌ها را بدون سقف باز کن</div>
              <div className="text-[9px] text-teal-200/80">
                سقف تعداد معامله و محدودیت ضرر روزانه فقط در دمو برداشته می‌شود تا AI از همه سیگنال‌ها یاد بگیرد (در حالت واقعی غیرفعال است).
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.risk.paperOpenAllSignals}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, paperOpenAllSignals: e.target.checked },
                }))
              }
              className="h-4 w-4 shrink-0 accent-teal-400"
            />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px]">
            <div>
              <div className="font-semibold text-amber-100">تست سیگنال‌های امتیاز پایین در دمو (ریسک ۰.۵x)</div>
              <div className="text-[9px] text-amber-200/80">
                چون ممکن است معاملات امتیاز پایین هم سود بدهند، ربات آن‌ها را در دمو با نصف ریسک تست می‌کند و آمار هر درجه (A+/A/B/C) را جداگانه یاد می‌گیرد. اگر خاموش باشد به‌صورت «سایه» پایش می‌شوند.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.risk.paperOpenLowScore}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, paperOpenLowScore: e.target.checked },
                }))
              }
              className="h-4 w-4 shrink-0 accent-amber-400"
            />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-xl border border-violet-500/25 bg-violet-500/10 px-3 py-2 text-[11px]">
            <div>
              <div className="font-semibold text-violet-100">باز کردن همه سیگنال‌های کانال بدون رد توسط AI</div>
              <div className="text-[9px] text-violet-200/80">
                هر سیگنالی کانال‌های بله/تلگرام دادند باز می‌شود (حتی اگر AI امتیاز پایین بدهد) تا برآیند واقعی کانال مشخص و با AI مقایسه شود.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.risk.channelOpenAllWithoutFilter}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, channelOpenAllWithoutFilter: e.target.checked },
                }))
              }
              className="h-4 w-4 shrink-0 accent-violet-400"
            />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-xl bg-slate-900/70 px-3 py-2 text-[11px]">
            <span className="text-slate-200">انتقال خودکار SL به نقطه ورود پس از TP1 (ریسک‌فری)</span>
            <input
              type="checkbox"
              checked={settings.risk.moveSlToBreakevenOnTp1}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, moveSlToBreakevenOnTp1: e.target.checked },
                }))
              }
              className="h-4 w-4 accent-teal-400"
            />
          </label>
        </div>
      </section>

      {/* Android Keep-Alive & Scanner */}
      <section className="glass-card rounded-2xl p-4">
        <div className="flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-sky-400" />
          <h2 className="text-xs font-bold text-slate-200">فعال‌ماندن خودکار روی اندروید و اسکنر</h2>
        </div>

        <div className="mt-3 space-y-2 text-[11px]">
          <label className="flex items-center justify-between rounded-xl bg-slate-900/70 px-3 py-2">
            <div>
              <div className="text-slate-200">سرویس پس‌زمینه دائم (Foreground Keep-Alive)</div>
              <div className="text-[9px] text-slate-400">از بسته‌شدن ربات توسط اندروید جلوگیری می‌کند</div>
            </div>
            <input
              type="checkbox"
              checked={settings.keepAliveEnabled}
              onChange={(e) => onUpdateSettings((prev) => ({ ...prev, keepAliveEnabled: e.target.checked }))}
              className="h-4 w-4 accent-teal-400"
            />
          </label>

          <label className="flex items-center justify-between rounded-xl bg-slate-900/70 px-3 py-2">
            <span className="text-slate-200">روشن نگه‌داشتن صفحه هنگام باز بودن اپ</span>
            <input
              type="checkbox"
              checked={settings.keepScreenOn}
              onChange={(e) => onUpdateSettings((prev) => ({ ...prev, keepScreenOn: e.target.checked }))}
              className="h-4 w-4 accent-teal-400"
            />
          </label>

          <label className="flex items-center justify-between rounded-xl bg-slate-900/70 px-3 py-2">
            <span className="text-slate-200">ارسال اعلان سیگنال جدید و خوردن TP/SL</span>
            <input
              type="checkbox"
              checked={settings.alertsEnabled}
              onChange={(e) => onUpdateSettings((prev) => ({ ...prev, alertsEnabled: e.target.checked }))}
              className="h-4 w-4 accent-teal-400"
            />
          </label>

          <label className="block pt-1">
            <span className="text-[10px] text-slate-400">فاصله اسکن خودکار (ثانیه)</span>
            <select
              value={settings.scanIntervalSec}
              onChange={(e) =>
                onUpdateSettings((prev) => ({ ...prev, scanIntervalSec: Number(e.target.value) }))
              }
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-white"
            >
              <option value={20}>هر ۲۰ ثانیه (سریع)</option>
              <option value={45}>هر ۴۵ ثانیه (پیشنهادی)</option>
              <option value={90}>هر ۹۰ ثانیه (کم‌مصرف)</option>
              <option value={180}>هر ۳ دقیقه</option>
            </select>
          </label>

          <div className="rounded-xl border border-sky-500/25 bg-sky-500/10 p-2.5 text-[10px] leading-relaxed text-sky-200">
            برای اجرای ۲۴ ساعته بدون توقف روی گوشی، در تنظیمات اندروید مسیر <strong>برنامه‌ها ← Fort AI ← باتری ← نامحدود (Unrestricted)</strong> را انتخاب کنید.
          </div>
        </div>
      </section>

      {/* Market Data Source */}
      <section className="glass-card rounded-2xl p-4">
        <div className="flex items-center gap-2">
          <Wifi className="h-4 w-4 text-emerald-400" />
          <h2 className="text-xs font-bold text-slate-200">منبع دریافت قیمت و کندل‌ها</h2>
        </div>
        <p className="mt-1 text-[10px] text-slate-400">
          در حالت زنده هرگز قیمت ساختگی نمایش داده نمی‌شود؛ اگر صرافی اول در دسترس نباشد از صرافی‌های واقعی دیگر (Toobit، Bybit، Binance، OKX، KuCoin، MEXC) گرفته می‌شود.
        </p>
        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          {DATA_MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => {
                onUpdateSettings((prev) => ({ ...prev, dataSourceMode: m.id }));
                onForceRescan();
              }}
              className={`rounded-xl border px-2 py-2 text-[10px] font-semibold ${
                settings.dataSourceMode === m.id
                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </section>

      {/* Watchlist with Verified Live Lookup */}
      <section className="glass-card rounded-2xl p-4">
        <div className="flex items-center gap-2">
          <Coins className="h-4 w-4 text-teal-400" />
          <h2 className="text-xs font-bold text-slate-200">ارزهای تحت نظر ({settings.watchlist.length})</h2>
        </div>
        <p className="mt-1 text-[10px] text-slate-400">
          هنگام افزودن هر ارز، قیمت دقیق آن مستقیم از صرافی تأیید می‌شود تا از تفاوت قیمت جلوگیری شود.
        </p>

        <div className="mt-2.5 flex gap-2">
          <input
            type="text"
            dir="ltr"
            value={newCoin}
            onChange={(e) => setNewCoin(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addCoin()}
            placeholder="مثلاً AVAX یا PEPE یا SUIUSDT..."
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-white"
          />
          <button
            onClick={addCoin}
            disabled={addingCoin}
            className="inline-flex items-center gap-1 rounded-xl bg-teal-400 px-3 text-xs font-bold text-slate-950 disabled:opacity-60"
          >
            {addingCoin ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            افزودن
          </button>
        </div>

        {addFeedback && (
          <div
            className={`mt-2 rounded-xl px-3 py-1.5 text-[10px] font-medium ${
              addFeedback.ok ? 'bg-emerald-500/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'
            }`}
          >
            {addFeedback.msg}
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-1.5">
          {settings.watchlist.map((sym) => (
            <span
              key={sym}
              className="ltr-num inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-200"
            >
              {sym}
              <button onClick={() => removeCoin(sym)} className="text-slate-400 hover:text-rose-400">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      </section>

      <div className="pb-2 text-center text-[10px] text-slate-500">
        Fort AI v1.3.0 APEX · موتور اختصاصی ۱۶ فکتوره · همه داده‌ها و کلیدهای API فقط به صورت محلی روی گوشی شما ذخیره می‌شوند.
      </div>
    </div>
  );
}
