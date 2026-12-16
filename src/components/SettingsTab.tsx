import { useState } from 'react';
import {
  AlertTriangle,
  Database,
  KeyRound,
  Plus,
  Shield,
  Smartphone,
  X,
} from 'lucide-react';
import type { AppSettings, DataSourceMode, ExchangeId, MarketType } from '../types/trading';
import { testExchangeConnection } from '../services/exchanges';
import { clearExchangeCooldowns } from '../services/marketData';

interface SettingsTabProps {
  settings: AppSettings;
  onUpdateSettings: (updater: (prev: AppSettings) => AppSettings) => void;
  onForceRescan: () => void;
}

const EXCHANGES: Array<{ id: ExchangeId; label: string; note: string }> = [
  { id: 'toobit', label: 'Toobit', note: 'اسپات و فیوچرز v2 (BTC-SWAP-USDT)' },
  { id: 'binance', label: 'Binance', note: 'اسپات و فیوچرز USDT-M + Testnet' },
  { id: 'bybit', label: 'Bybit', note: 'حساب Unified v5 + Testnet' },
];

export function SettingsTab({ settings, onUpdateSettings, onForceRescan }: SettingsTabProps) {
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [newCoin, setNewCoin] = useState('');
  const [confirmLive, setConfirmLive] = useState(false);

  const activeCreds = settings.credentials[settings.exchange];

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testExchangeConnection(settings.exchange, settings.marketType, activeCreds);
      setTestResult({ ok: res.ok, msg: res.messageFa });
    } finally {
      setTesting(false);
    }
  };

  const handleAddCoin = () => {
    const clean = newCoin.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length < 2) return;
    const sym = clean.endsWith('USDT') ? clean : `${clean}USDT`;
    if (!settings.watchlist.includes(sym)) {
      onUpdateSettings((prev) => ({ ...prev, watchlist: [...prev.watchlist, sym] }));
    }
    setNewCoin('');
  };

  const handleRemoveCoin = (sym: string) => {
    if (settings.watchlist.length <= 1) return;
    onUpdateSettings((prev) => ({
      ...prev,
      watchlist: prev.watchlist.filter((s) => s !== sym),
    }));
  };

  return (
    <div className="space-y-4">
      {/* Execution Mode */}
      <section className="glass-card rounded-2xl p-4">
        <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
          <KeyRound className="h-4 w-4 text-teal-400" />
          حالت اجرا و اتصال به صرافی
        </h2>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            onClick={() => {
              setConfirmLive(false);
              onUpdateSettings((prev) => ({ ...prev, executionMode: 'paper' }));
            }}
            className={`rounded-xl border p-3 text-right transition ${
              settings.executionMode === 'paper'
                ? 'border-teal-400 bg-teal-500/15 text-white'
                : 'border-slate-800 bg-slate-900/70 text-slate-300'
            }`}
          >
            <div className="text-xs font-extrabold">شبیه‌سازی (Paper)</div>
            <div className="mt-0.5 text-[10px] text-slate-400">بدون ریسک مالی · پیشنهادی</div>
          </button>
          <button
            onClick={() => {
              if (settings.executionMode === 'live') return;
              setConfirmLive(true);
            }}
            className={`rounded-xl border p-3 text-right transition ${
              settings.executionMode === 'live'
                ? 'border-rose-400 bg-rose-500/15 text-white'
                : 'border-slate-800 bg-slate-900/70 text-slate-300'
            }`}
          >
            <div className="text-xs font-extrabold">ترید واقعی (Live API)</div>
            <div className="mt-0.5 text-[10px] text-slate-400">ارسال سفارش به صرافی</div>
          </button>
        </div>

        {confirmLive && settings.executionMode !== 'live' && (
          <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-[11px] text-rose-100">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="h-4 w-4 text-rose-400" />
              تأیید فعال‌سازی ترید واقعی
            </div>
            <p className="mt-1 leading-relaxed text-rose-200/90">
              در این حالت معاملات واقعی با سرمایه حساب صرافی شما باز می‌شوند. مطمئن شوید مجوز <strong>Withdraw (برداشت)</strong> روی کلید API غیرفعال است و مدیریت ریسک را با سرمایه کم تنظیم کرده‌اید.
            </p>
            <div className="mt-2.5 flex gap-2">
              <button
                onClick={() => {
                  onUpdateSettings((prev) => ({ ...prev, executionMode: 'live' }));
                  setConfirmLive(false);
                }}
                className="rounded-lg bg-rose-500 px-3 py-1.5 text-[11px] font-bold text-white"
              >
                متوجه شدم، فعال کن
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

        {/* Exchange Picker */}
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {EXCHANGES.map((ex) => (
            <button
              key={ex.id}
              onClick={() => {
                setTestResult(null);
                onUpdateSettings((prev) => ({ ...prev, exchange: ex.id }));
              }}
              className={`rounded-xl py-2 text-xs font-bold transition ${
                settings.exchange === ex.id
                  ? 'bg-sky-400 text-slate-950'
                  : 'bg-slate-900 text-slate-300'
              }`}
            >
              {ex.label}
            </button>
          ))}
        </div>
        <div className="mt-1 text-[10px] text-slate-400">
          {EXCHANGES.find((e) => e.id === settings.exchange)?.note}
        </div>

        {/* Market type + testnet */}
        <div className="mt-3 flex items-center gap-2">
          {(['futures', 'spot'] as MarketType[]).map((mt) => (
            <button
              key={mt}
              onClick={() => onUpdateSettings((prev) => ({ ...prev, marketType: mt }))}
              className={`flex-1 rounded-xl py-1.5 text-[11px] font-bold ${
                settings.marketType === mt ? 'bg-slate-700 text-teal-300' : 'bg-slate-900 text-slate-400'
              }`}
            >
              {mt === 'futures' ? 'فیوچرز (LONG/SHORT)' : 'اسپات (فقط خرید)'}
            </button>
          ))}
          {settings.exchange !== 'toobit' && (
            <button
              onClick={() =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  credentials: {
                    ...prev.credentials,
                    [prev.exchange]: {
                      ...prev.credentials[prev.exchange],
                      testnet: !prev.credentials[prev.exchange].testnet,
                    },
                  },
                }))
              }
              className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold ${
                activeCreds.testnet ? 'bg-amber-400/20 text-amber-300' : 'bg-slate-900 text-slate-400'
              }`}
            >
              Testnet {activeCreds.testnet ? '✓' : ''}
            </button>
          )}
        </div>

        {/* API Keys */}
        <div className="mt-3 space-y-2">
          <input
            type="text"
            dir="ltr"
            value={activeCreds.apiKey}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                credentials: {
                  ...prev.credentials,
                  [prev.exchange]: { ...prev.credentials[prev.exchange], apiKey: e.target.value },
                },
              }))
            }
            placeholder={`${settings.exchange.toUpperCase()} API Key`}
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none"
          />
          <input
            type="password"
            dir="ltr"
            value={activeCreds.apiSecret}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                credentials: {
                  ...prev.credentials,
                  [prev.exchange]: { ...prev.credentials[prev.exchange], apiSecret: e.target.value },
                },
              }))
            }
            placeholder={`${settings.exchange.toUpperCase()} API Secret`}
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none"
          />
          <button
            onClick={handleTest}
            disabled={testing}
            className="w-full rounded-xl border border-teal-500/40 bg-teal-500/15 py-2 text-xs font-bold text-teal-200 disabled:opacity-60"
          >
            {testing ? 'در حال بررسی اتصال...' : `تست اتصال و موجودی ${settings.exchange.toUpperCase()}`}
          </button>
          {testResult && (
            <div
              className={`rounded-xl p-2 text-[11px] ${
                testResult.ok ? 'bg-emerald-500/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'
              }`}
            >
              {testResult.msg}
            </div>
          )}
          <div className="text-[10px] text-slate-500">
            کلیدها فقط روی حافظه محلی گوشی شما ذخیره می‌شوند و به هیچ سرور واسطه‌ای ارسال نمی‌گردند.
          </div>
        </div>
      </section>

      {/* Risk Management */}
      <section className="glass-card rounded-2xl p-4">
        <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
          <Shield className="h-4 w-4 text-emerald-400" />
          مدیریت ریسک و قوانین ترید خودکار
        </h2>

        <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
          <label className="rounded-xl bg-slate-900/75 p-2.5">
            <span className="text-[10px] text-slate-400">موجودی اولیه دمو ($)</span>
            <input
              type="number"
              dir="ltr"
              min={50}
              step={100}
              value={settings.paperInitialBalance}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  paperInitialBalance: Math.max(50, Number(e.target.value) || 1000),
                }))
              }
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-1 text-xs font-bold text-white"
            />
          </label>
          <label className="rounded-xl bg-slate-900/75 p-2.5">
            <span className="text-[10px] text-slate-400">ریسک هر معامله (%)</span>
            <input
              type="number"
              dir="ltr"
              min={0.25}
              max={10}
              step={0.25}
              value={settings.risk.riskPerTradePct}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, riskPerTradePct: Math.max(0.25, Math.min(10, Number(e.target.value) || 1)) },
                }))
              }
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-1 text-xs font-bold text-white"
            />
          </label>
          <label className="rounded-xl bg-slate-900/75 p-2.5">
            <span className="text-[10px] text-slate-400">اهرم پیش‌فرض (1x-20x)</span>
            <input
              type="number"
              dir="ltr"
              min={1}
              max={20}
              value={settings.risk.leverage}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, leverage: Math.max(1, Math.min(20, Number(e.target.value) || 1)) },
                }))
              }
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-1 text-xs font-bold text-white"
            />
          </label>
          <label className="rounded-xl bg-slate-900/75 p-2.5">
            <span className="text-[10px] text-slate-400">حداکثر معامله همزمان</span>
            <input
              type="number"
              dir="ltr"
              min={1}
              max={10}
              value={settings.risk.maxOpenTrades}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, maxOpenTrades: Math.max(1, Math.min(10, Number(e.target.value) || 3)) },
                }))
              }
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-1 text-xs font-bold text-white"
            />
          </label>
          <label className="rounded-xl bg-slate-900/75 p-2.5">
            <span className="text-[10px] text-slate-400">سقف ضرر روزانه (توقف %)</span>
            <input
              type="number"
              dir="ltr"
              min={1}
              max={25}
              value={settings.risk.maxDailyLossPct}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, maxDailyLossPct: Math.max(1, Math.min(25, Number(e.target.value) || 5)) },
                }))
              }
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-1 text-xs font-bold text-white"
            />
          </label>
          <label className="rounded-xl bg-slate-900/75 p-2.5">
            <span className="text-[10px] text-slate-400">حداقل اطمینان AI (%)</span>
            <input
              type="number"
              dir="ltr"
              min={50}
              max={85}
              value={settings.risk.minConfidence}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, minConfidence: Math.max(50, Math.min(85, Number(e.target.value) || 60)) },
                }))
              }
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-1 text-xs font-bold text-white"
            />
          </label>
          <label className="rounded-xl bg-slate-900/75 p-2.5">
            <span className="text-[10px] text-slate-400">حداقل نسبت R:R</span>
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
                  risk: { ...prev.risk, minRiskReward: Math.max(1, Math.min(5, Number(e.target.value) || 1.5)) },
                }))
              }
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-1 text-xs font-bold text-white"
            />
          </label>
          <label className="rounded-xl bg-slate-900/75 p-2.5">
            <span className="text-[10px] text-slate-400">حداقل امتیاز سیگنال کانال</span>
            <input
              type="number"
              dir="ltr"
              min={40}
              max={90}
              value={settings.risk.minChannelAiScore}
              onChange={(e) =>
                onUpdateSettings((prev) => ({
                  ...prev,
                  risk: { ...prev.risk, minChannelAiScore: Math.max(40, Math.min(90, Number(e.target.value) || 66)) },
                }))
              }
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-1 text-xs font-bold text-white"
            />
          </label>
        </div>

        {/* Toggles */}
        <div className="mt-3 space-y-2">
          {[
            {
              label: 'باز کردن خودکار سیگنال‌های Fort AI',
              desc: 'به محض پیدا شدن سیگنال قوی بالای آستانه، بدون کلیک شما باز شود',
              checked: settings.risk.autoExecuteAiSignals,
              onToggle: () =>
                onUpdateSettings((p) => ({
                  ...p,
                  risk: { ...p.risk, autoExecuteAiSignals: !p.risk.autoExecuteAiSignals },
                })),
            },
            {
              label: 'انتقال خودکار SL به نقطه ورود (ریسک‌فری) بعد از TP1',
              desc: 'پس از برخورد تارگت اول، معامله بدون ضرر محافظت می‌شود',
              checked: settings.risk.moveSlToBreakevenOnTp1,
              onToggle: () =>
                onUpdateSettings((p) => ({
                  ...p,
                  risk: { ...p.risk, moveSlToBreakevenOnTp1: !p.risk.moveSlToBreakevenOnTp1 },
                })),
            },
            {
              label: 'حد ضرر متحرک (Trailing Stop) بعد از TP1',
              desc: 'حد ضرر را هم‌گام با رشد سود در جهت معامله جابه‌جا می‌کند',
              checked: settings.risk.trailingAfterTp1,
              onToggle: () =>
                onUpdateSettings((p) => ({
                  ...p,
                  risk: { ...p.risk, trailingAfterTp1: !p.risk.trailingAfterTp1 },
                })),
            },
          ].map((item) => (
            <button
              key={item.label}
              onClick={item.onToggle}
              className="flex w-full items-center justify-between gap-3 rounded-xl bg-slate-900/70 px-3 py-2.5 text-right"
            >
              <div>
                <div className="text-xs font-semibold text-slate-100">{item.label}</div>
                <div className="text-[10px] text-slate-400">{item.desc}</div>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  item.checked ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                }`}
              >
                {item.checked ? 'روشن' : 'خاموش'}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Android Keep-Alive & Data Source */}
      <section className="glass-card rounded-2xl p-4">
        <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
          <Smartphone className="h-4 w-4 text-sky-400" />
          فعال نگه‌داشتن اندروید و منبع دیتا
        </h2>

        <div className="mt-3 space-y-2">
          <button
            onClick={() => onUpdateSettings((p) => ({ ...p, keepAliveEnabled: !p.keepAliveEnabled }))}
            className="flex w-full items-center justify-between rounded-xl bg-slate-900/70 px-3 py-2.5 text-right"
          >
            <div>
              <div className="text-xs font-semibold text-slate-100">سرویس پایدار اندروید (Foreground Service)</div>
              <div className="text-[10px] text-slate-400">از بسته‌شدن ربات در پس‌زمینه تا وقتی اینترنت روشن است جلوگیری می‌کند</div>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                settings.keepAliveEnabled ? 'bg-teal-400 text-slate-950' : 'bg-slate-800 text-slate-400'
              }`}
            >
              {settings.keepAliveEnabled ? 'روشن' : 'خاموش'}
            </span>
          </button>

          <button
            onClick={() => onUpdateSettings((p) => ({ ...p, keepScreenOn: !p.keepScreenOn }))}
            className="flex w-full items-center justify-between rounded-xl bg-slate-900/70 px-3 py-2.5 text-right"
          >
            <div>
              <div className="text-xs font-semibold text-slate-100">روشن نگه‌داشتن صفحه نمایش (Wake Lock)</div>
              <div className="text-[10px] text-slate-400">هنگام باز بودن اپ از خاموش‌شدن صفحه جلوگیری می‌کند</div>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                settings.keepScreenOn ? 'bg-teal-400 text-slate-950' : 'bg-slate-800 text-slate-400'
              }`}
            >
              {settings.keepScreenOn ? 'روشن' : 'خاموش'}
            </span>
          </button>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <label className="rounded-xl bg-slate-900/75 p-2.5">
            <span className="flex items-center gap-1 text-[10px] text-slate-400">
              <Database className="h-3 w-3" />
              منبع قیمت لحظه‌ای
            </span>
            <select
              value={settings.dataSourceMode}
              onChange={(e) => {
                clearExchangeCooldowns();
                onUpdateSettings((p) => ({ ...p, dataSourceMode: e.target.value as DataSourceMode }));
                onForceRescan();
              }}
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-1.5 text-xs text-white"
            >
              <option value="auto">خودکار (Binance/Bybit/Toobit)</option>
              <option value="toobit">فقط Toobit</option>
              <option value="binance">فقط Binance</option>
              <option value="bybit">فقط Bybit</option>
              <option value="simulated">شبیه‌سازی آفلاین (Demo)</option>
            </select>
          </label>

          <label className="rounded-xl bg-slate-900/75 p-2.5">
            <span className="text-[10px] text-slate-400">بازه اسکن خودکار</span>
            <select
              value={settings.scanIntervalSec}
              onChange={(e) =>
                onUpdateSettings((p) => ({ ...p, scanIntervalSec: Number(e.target.value) || 45 }))
              }
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-1.5 text-xs text-white"
            >
              <option value={15}>هر ۱۵ ثانیه</option>
              <option value={30}>هر ۳۰ ثانیه</option>
              <option value={45}>هر ۴۵ ثانیه</option>
              <option value={60}>هر ۱ دقیقه</option>
              <option value={180}>هر ۳ دقیقه</option>
              <option value={300}>هر ۵ دقیقه</option>
            </select>
          </label>
        </div>

        {/* Watchlist Editor */}
        <div className="mt-4">
          <div className="mb-1.5 text-[11px] font-bold text-slate-200">مدیریت لیست ارزها (Watchlist)</div>
          <div className="flex gap-1.5">
            <input
              type="text"
              dir="ltr"
              value={newCoin}
              onChange={(e) => setNewCoin(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddCoin()}
              placeholder="مثلاً AVAX یا LINKUSDT"
              className="flex-1 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
            />
            <button
              onClick={handleAddCoin}
              className="inline-flex items-center gap-1 rounded-xl bg-teal-400 px-3 py-1.5 text-xs font-bold text-slate-950"
            >
              <Plus className="h-3.5 w-3.5" />
              افزودن
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {settings.watchlist.map((sym) => (
              <span
                key={sym}
                className="ltr-num inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-100"
              >
                {sym}
                {settings.watchlist.length > 1 && (
                  <button
                    onClick={() => handleRemoveCoin(sym)}
                    className="text-slate-400 hover:text-rose-400"
                    aria-label={`حذف ${sym}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
