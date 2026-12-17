import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  FlaskConical,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import type {
  AIBrainState,
  AppSettings,
  ChannelStats,
  ChannelVerification,
  ParsedChannelSignal,
  TrackedSignal,
  TradeExecutionSource,
} from '../types/trading';
import { getBrainSummary } from '../engine/learner';
import { parseChannelSignal } from '../engine/signalParser';
import { isSignalOpen } from '../engine/tracker';
import {
  isAndroidNative,
  openNotificationListenerSettings,
} from '../services/nativeBridge';
import { testBaleBot, testTelegramBot } from '../services/telegram';
import { formatPrice, formatR, formatUsdt } from '../utils/format';

interface ChannelsTabProps {
  settings: AppSettings;
  brain: AIBrainState;
  signals: TrackedSignal[];
  channelStats: Record<string, ChannelStats>;
  notifPermissionGranted: boolean;
  onRefreshNotifPermission: () => void;
  onSyncPendingNotifications: () => void;
  onUpdateSettings: (updater: (prev: AppSettings) => AppSettings) => void;
  onVerifyChannelSignal: (parsed: ParsedChannelSignal) => Promise<{
    verification: ChannelVerification;
    marketPrice: number;
  }>;
  onExecuteChannelSignal: (parsed: ParsedChannelSignal) => Promise<void>;
  onPollTelegramNow: () => Promise<void>;
  onPollBaleNow: () => Promise<void>;
}

const APP_PACKAGES = [
  { id: 'ir.nasim', label: 'بله (Bale)' },
  { id: 'org.telegram.messenger', label: 'Telegram' },
  { id: 'org.telegram.messenger.web', label: 'Telegram (Direct)' },
  { id: 'org.thunderdog.challegram', label: 'Telegram X' },
  { id: 'org.telegram.plus', label: 'Plus Messenger' },
  { id: 'com.whatsapp', label: 'WhatsApp' },
  { id: 'com.discord', label: 'Discord' },
];

const SAMPLE_SIGNALS = [
  {
    label: 'نمونه بله (فارسی)',
    channel: 'کانال سیگنال بله',
    text: `🟢 سیگنال اتریوم (لانگ)\nاهرم: 5x\nنقطه ورود: ۳۴۰۰ تا ۳۴۲۵\nهدف ۱: ۳۴۹۰\nهدف ۲: ۳۵۶۰\nهدف ۳: ۳۶۵۰\nحد ضرر: ۳۳۳۰`,
  },
  {
    label: 'نمونه انگلیسی (SOL)',
    channel: 'Alpha Signals Pro',
    text: `#SOL/USDT SHORT 🔴\nLeverage: Cross 4x\nEntry: Market\nTP1: 193.5\nTP2: 188.0\nTP3: 181.5\nSL: 204.2`,
  },
  {
    label: 'نمونه تک‌خطی (BTC)',
    channel: 'Fast Scalp',
    text: `$BTCUSDT LONG Entry: 96,200 SL: 94,800 TP1: 97,800 TP2: 99,500`,
  },
];

export function ChannelsTab({
  settings,
  brain,
  signals,
  channelStats,
  notifPermissionGranted,
  onRefreshNotifPermission,
  onSyncPendingNotifications,
  onUpdateSettings,
  onVerifyChannelSignal,
  onExecuteChannelSignal,
  onPollTelegramNow,
  onPollBaleNow,
}: ChannelsTabProps) {
  const [channelName, setChannelName] = useState('کانال سیگنال بله');
  const [rawText, setRawText] = useState(SAMPLE_SIGNALS[0].text);
  const [verification, setVerification] = useState<{
    parsed: ParsedChannelSignal;
    result: ChannelVerification;
    marketPrice: number;
  } | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [baleStatus, setBaleStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [baleTesting, setBaleTesting] = useState(false);
  const [tgStatus, setTgStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [tgTesting, setTgTesting] = useState(false);
  const [keywordInput, setKeywordInput] = useState('');

  const nativeAndroid = isAndroidNative();

  const liveParsed = useMemo(
    () => parseChannelSignal(rawText, channelName, 'manual'),
    [rawText, channelName]
  );

  const handleVerify = async () => {
    if (!liveParsed) return;
    setVerifying(true);
    try {
      const { verification: res, marketPrice } = await onVerifyChannelSignal(liveParsed);
      setVerification({ parsed: liveParsed, result: res, marketPrice });
    } finally {
      setVerifying(false);
    }
  };

  const handleTestBale = async () => {
    setBaleTesting(true);
    setBaleStatus(null);
    try {
      const res = await testBaleBot(settings.bale.botToken);
      setBaleStatus({ ok: res.ok, msg: res.messageFa });
    } finally {
      setBaleTesting(false);
    }
  };

  const handleTestTelegram = async () => {
    setTgTesting(true);
    setTgStatus(null);
    try {
      const res = await testTelegramBot(settings.telegram.botToken);
      setTgStatus({ ok: res.ok, msg: res.messageFa });
    } finally {
      setTgTesting(false);
    }
  };

  const togglePackage = (pkg: string) => {
    onUpdateSettings((prev) => {
      const exists = prev.notificationListener.allowedPackages.includes(pkg);
      return {
        ...prev,
        notificationListener: {
          ...prev.notificationListener,
          allowedPackages: exists
            ? prev.notificationListener.allowedPackages.filter((p) => p !== pkg)
            : [...prev.notificationListener.allowedPackages, pkg],
        },
      };
    });
  };

  const addKeyword = () => {
    const kw = keywordInput.trim();
    if (!kw) return;
    onUpdateSettings((prev) => ({
      ...prev,
      notificationListener: {
        ...prev.notificationListener,
        channelKeywords: Array.from(new Set([...prev.notificationListener.channelKeywords, kw])),
      },
    }));
    setKeywordInput('');
  };

  const removeKeyword = (kw: string) => {
    onUpdateSettings((prev) => ({
      ...prev,
      notificationListener: {
        ...prev.notificationListener,
        channelKeywords: prev.notificationListener.channelKeywords.filter((k) => k !== kw),
      },
    }));
  };

  const leaderboard = Object.values(channelStats).sort((a, b) => b.totalR - a.totalR);

  return (
    <div className="space-y-4">
      {/* 1. Smart Signal Parser & AI Gatekeeper Lab */}
      <section className="glass-card rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-teal-300">
            <FlaskConical className="h-4 w-4" />
            تحلیل و تست سیگنال کانال (فارسی / انگلیسی)
          </h2>
          <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
            حداقل امتیاز AI: {settings.risk.minChannelAiScore}
          </span>
        </div>

        <p className="mt-1 text-[11px] text-slate-400">
          متن سیگنال هر کانالی (بله، تلگرام و...) را اینجا پیست کنید تا Fort AI آن را استخراج کرده، با ۱۶ ماژول APEX بررسی کند و تأیید یا رد نماید.
        </p>

        {/* Sample quick chips */}
        <div className="no-scrollbar mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5">
          {SAMPLE_SIGNALS.map((s) => (
            <button
              key={s.label}
              onClick={() => {
                setChannelName(s.channel);
                setRawText(s.text);
                setVerification(null);
              }}
              className="shrink-0 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-[10px] text-slate-200 hover:border-teal-400/50"
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="mt-3 space-y-2">
          <input
            type="text"
            value={channelName}
            onChange={(e) => setChannelName(e.target.value)}
            placeholder="نام کانال سیگنال"
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none"
          />
          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setVerification(null);
            }}
            placeholder="متن سیگنال بله یا تلگرام را اینجا پیست کنید..."
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs leading-relaxed text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none"
          />
        </div>

        {/* Live parsed preview */}
        {liveParsed ? (
          <div className="mt-2.5 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="ltr-num font-extrabold text-white">{liveParsed.symbol}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    liveParsed.side === 'LONG' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  {liveParsed.side}
                </span>
                {liveParsed.leverage && (
                  <span className="ltr-num rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] text-amber-300">
                    {liveParsed.leverage}x
                  </span>
                )}
              </div>
              <span className="text-[10px] text-emerald-300">تشخیص خودکار موفق ({liveParsed.confidence}%)</span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center text-[10px]">
              <div className="rounded-lg bg-slate-950/70 p-1.5">
                <div className="text-slate-500">ورود</div>
                <div className="ltr-num font-bold text-sky-300">
                  {liveParsed.isMarket
                    ? 'MARKET'
                    : liveParsed.entryRange
                      ? `${formatPrice(liveParsed.entryRange[0])}-${formatPrice(liveParsed.entryRange[1])}`
                      : formatPrice(liveParsed.entry)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/70 p-1.5">
                <div className="text-slate-500">SL</div>
                <div className="ltr-num font-bold text-rose-300">{formatPrice(liveParsed.stopLoss)}</div>
              </div>
              <div className="rounded-lg bg-slate-950/70 p-1.5">
                <div className="text-slate-500">تارگت‌ها</div>
                <div className="ltr-num truncate font-bold text-emerald-300">
                  {liveParsed.takeProfits.length > 0
                    ? liveParsed.takeProfits.map((t) => formatPrice(t)).join(' / ')
                    : 'خودکار'}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-2 rounded-xl bg-slate-900/60 p-2.5 text-[11px] text-slate-400">
            سیگنال معتبری در متن تشخیص داده نشد (حداقل نام ارز و جهت یا قیمت ورود/تارگت لازم است).
          </div>
        )}

        <div className="mt-3 flex gap-2">
          <button
            onClick={handleVerify}
            disabled={!liveParsed || verifying}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-400 py-2 text-xs font-extrabold text-slate-950 transition active:scale-[0.99] disabled:opacity-50"
          >
            <Sparkles className={`h-3.5 w-3.5 ${verifying ? 'animate-spin' : ''}`} />
            {verifying ? 'در حال بررسی...' : 'تحلیل مجدد با Fort AI'}
          </button>
          <button
            onClick={() => liveParsed && onExecuteChannelSignal(liveParsed)}
            disabled={!liveParsed}
            className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 disabled:opacity-50"
          >
            باز کردن مستقیم
          </button>
        </div>

        {/* Verification Verdict */}
        {verification && (
          <div
            className={`mt-3 rounded-xl border p-3 text-[11px] ${
              verification.result.verdict === 'APPROVE'
                ? 'border-emerald-500/35 bg-emerald-500/10'
                : verification.result.verdict === 'CAUTION'
                  ? 'border-amber-500/35 bg-amber-500/10'
                  : 'border-rose-500/35 bg-rose-500/10'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-extrabold text-white">
                {verification.result.verdict === 'APPROVE' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : verification.result.verdict === 'CAUTION' ? (
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                ) : (
                  <XCircle className="h-4 w-4 text-rose-400" />
                )}
                {verification.result.verdictLabelFa}
              </div>
              <div className="ltr-num text-xs font-black text-white">
                امتیاز: {verification.result.score}/100 · R:R 1:{verification.result.riskReward}
              </div>
            </div>
            <div className="mt-1 text-[10px] text-slate-300">
              قیمت فعلی بازار: <span className="ltr-num font-bold">${formatPrice(verification.marketPrice)}</span>
            </div>
            <div className="mt-2 space-y-1">
              {verification.result.reasonsFa.map((r, i) => (
                <div key={i} className="text-emerald-200">
                  ✓ {r}
                </div>
              ))}
              {verification.result.warningsFa.map((w, i) => (
                <div key={i} className="text-amber-200">
                  ! {w}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 2. Android Notification Listener */}
      <section className="glass-card rounded-2xl p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
              <Bell className="h-4 w-4 text-amber-400" />
              شنود اعلان اندروید (بدون نیاز به ادمین بودن)
            </h2>
            <p className="mt-1 text-[11px] text-slate-400">
              پیام‌های کانال‌های سیگنال VIP که در <strong>بله (Bale)</strong>، تلگرام، واتساپ یا دیسکورد عضو هستید را مستقیم از نوتیفیکیشن گوشی می‌خواند، با AI می‌سنجد و در صورت تأیید باز می‌کند.
            </p>
          </div>
          <button
            onClick={() =>
              onUpdateSettings((prev) => ({
                ...prev,
                notificationListener: {
                  ...prev.notificationListener,
                  enabled: !prev.notificationListener.enabled,
                },
              }))
            }
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition ${
              settings.notificationListener.enabled
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {settings.notificationListener.enabled ? 'روشن' : 'خاموش'}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-slate-900/80 p-2.5 text-[11px]">
          <span
            className={`h-2 w-2 rounded-full ${
              nativeAndroid
                ? notifPermissionGranted
                  ? 'bg-emerald-400'
                  : 'bg-rose-400'
                : 'bg-amber-400'
            }`}
          />
          <span className="flex-1 text-slate-200">
            {nativeAndroid
              ? notifPermissionGranted
                ? 'دسترسی خواندن اعلان اندروید فعال است'
                : 'دسترسی Notification Access هنوز داده نشده'
              : 'این قابلیت روی اپلیکیشن نصب‌شده اندروید (APK) فعال می‌شود (در مرورگر قابل دسترس نیست)'}
          </span>
          {nativeAndroid && (
            <div className="flex gap-1.5">
              <button
                onClick={async () => {
                  await openNotificationListenerSettings();
                }}
                className="rounded-lg bg-amber-400 px-2.5 py-1 text-[10px] font-bold text-slate-950"
              >
                باز کردن تنظیمات
              </button>
              <button
                onClick={() => {
                  onRefreshNotifPermission();
                  onSyncPendingNotifications();
                }}
                className="rounded-lg bg-slate-800 p-1.5 text-slate-200"
                aria-label="بررسی مجدد"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Allowed apps */}
        <div className="mt-3">
          <div className="mb-1.5 text-[10px] font-semibold text-slate-400">اپلیکیشن‌های مجاز برای شنود:</div>
          <div className="flex flex-wrap gap-1.5">
            {APP_PACKAGES.map((app) => {
              const selected = settings.notificationListener.allowedPackages.includes(app.id);
              return (
                <button
                  key={app.id}
                  onClick={() => togglePackage(app.id)}
                  className={`rounded-lg px-2.5 py-1 text-[10px] font-semibold transition ${
                    selected
                      ? 'bg-teal-500/20 text-teal-200 ring-1 ring-teal-500/40'
                      : 'bg-slate-900 text-slate-400'
                  }`}
                >
                  {app.label}
                </button>
              );
            })}
          </div>
          <div className="mt-2 rounded-xl border border-teal-500/20 bg-teal-500/5 p-2 text-[10px] leading-relaxed text-teal-100/90">
            <strong>نکته برای پیام‌رسان بله:</strong> کانال سیگنال را در بله از حالت بی‌صدا (Mute) خارج کنید و در تنظیمات اعلان بله گزینه نمایش متن پیام را روشن بگذارید. نیاز به ادمین بودن نیست!
          </div>
        </div>

        {/* Channel name keywords filter */}
        <div className="mt-3">
          <div className="mb-1 text-[10px] font-semibold text-slate-400">
            فیلتر نام کانال/فرستنده (خالی = همه اعلان‌های حاوی سیگنال):
          </div>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={keywordInput}
              onChange={(e) => setKeywordInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addKeyword()}
              placeholder="مثلاً: VIP Signal یا اسم کانال..."
              className="flex-1 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none"
            />
            <button
              onClick={addKeyword}
              className="rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200"
            >
              افزودن
            </button>
          </div>
          {settings.notificationListener.channelKeywords.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {settings.notificationListener.channelKeywords.map((kw) => (
                <span
                  key={kw}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200"
                >
                  {kw}
                  <button onClick={() => removeKeyword(kw)} className="text-rose-400">
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 3. Bale Bot API (tapi.bale.ai) */}
      <section className="glass-card rounded-2xl border border-teal-500/20 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-xs font-bold text-teal-200">
              <Send className="h-4 w-4 text-teal-400" />
              اتصال مستقیم بازوی بله (Bale Bot API · بدون فیلترشکن)
            </h2>
            <p className="mt-1 text-[11px] text-slate-400">
              اگر خودتان ادمین کانال در بله هستید، از <span className="ltr-num text-slate-200">@BotFather</span> در بله بازو بسازید، آن را ادمین کانال کنید و توکن آن را اینجا بگذارید (متصل به <span className="ltr-num">tapi.bale.ai</span>).
            </p>
          </div>
          <button
            onClick={() =>
              onUpdateSettings((prev) => ({
                ...prev,
                bale: { ...prev.bale, enabled: !prev.bale.enabled },
              }))
            }
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition ${
              settings.bale.enabled ? 'bg-teal-400 text-slate-950' : 'bg-slate-800 text-slate-300'
            }`}
          >
            {settings.bale.enabled ? 'روشن' : 'خاموش'}
          </button>
        </div>

        <div className="mt-3 space-y-2">
          <input
            type="password"
            dir="ltr"
            value={settings.bale.botToken}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                bale: { ...prev.bale, botToken: e.target.value },
              }))
            }
            placeholder="توکن بازوی بله (مثلاً 123456789:xxxxxxxxxxxxxxxx)"
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none"
          />
          <input
            type="text"
            dir="ltr"
            value={settings.bale.channelFilter}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                bale: { ...prev.bale, channelFilter: e.target.value },
              }))
            }
            placeholder="فیلتر اختیاری: @channel_username یا شناسه/نام کانال"
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none"
          />
        </div>

        <div className="mt-2.5 flex gap-2">
          <button
            onClick={handleTestBale}
            disabled={baleTesting}
            className="flex-1 rounded-xl border border-teal-500/40 bg-teal-500/15 py-2 text-xs font-bold text-teal-200 disabled:opacity-60"
          >
            {baleTesting ? 'در حال تست...' : 'تست اتصال ربات بله'}
          </button>
          <button
            onClick={onPollBaleNow}
            disabled={!settings.bale.botToken}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 disabled:opacity-50"
          >
            <Radio className="h-3.5 w-3.5" />
            دریافت پیام‌ها
          </button>
        </div>

        {baleStatus && (
          <div
            className={`mt-2 rounded-xl p-2 text-[11px] ${
              baleStatus.ok ? 'bg-emerald-500/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'
            }`}
          >
            {baleStatus.msg}
          </div>
        )}
      </section>

      {/* 4. Telegram Bot API */}
      <section className="glass-card rounded-2xl p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
              <Send className="h-4 w-4 text-sky-400" />
              اتصال مستقیم ربات تلگرام (Bot API)
            </h2>
            <p className="mt-1 text-[11px] text-slate-400">
              اگر خودتان ادمین کانال هستید، ربات ساخته‌شده در @BotFather را ادمین کانال کنید و توکن آن را اینجا بگذارید.
            </p>
          </div>
          <button
            onClick={() =>
              onUpdateSettings((prev) => ({
                ...prev,
                telegram: { ...prev.telegram, enabled: !prev.telegram.enabled },
              }))
            }
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition ${
              settings.telegram.enabled ? 'bg-sky-400 text-slate-950' : 'bg-slate-800 text-slate-300'
            }`}
          >
            {settings.telegram.enabled ? 'روشن' : 'خاموش'}
          </button>
        </div>

        <div className="mt-3 space-y-2">
          <input
            type="password"
            dir="ltr"
            value={settings.telegram.botToken}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                telegram: { ...prev.telegram, botToken: e.target.value },
              }))
            }
            placeholder="123456789:AAHxxxxxxxxxxxxxxxxxxxx"
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
          <input
            type="text"
            dir="ltr"
            value={settings.telegram.channelFilter}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                telegram: { ...prev.telegram, channelFilter: e.target.value },
              }))
            }
            placeholder="فیلتر اختیاری: @channel_username یا -1001234567890"
            className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div className="mt-2.5 flex gap-2">
          <button
            onClick={handleTestTelegram}
            disabled={tgTesting}
            className="flex-1 rounded-xl border border-sky-500/40 bg-sky-500/15 py-2 text-xs font-bold text-sky-200 disabled:opacity-60"
          >
            {tgTesting ? 'در حال تست...' : 'تست اتصال ربات'}
          </button>
          <button
            onClick={onPollTelegramNow}
            disabled={!settings.telegram.botToken}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 disabled:opacity-50"
          >
            <Radio className="h-3.5 w-3.5" />
            دریافت پیام‌ها
          </button>
        </div>

        {tgStatus && (
          <div
            className={`mt-2 rounded-xl p-2 text-[11px] ${
              tgStatus.ok ? 'bg-emerald-500/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'
            }`}
          >
            {tgStatus.msg}
          </div>
        )}
      </section>

      {/* Auto-execute channel rule toggles */}
      {(() => {
        const isPaper = settings.executionMode === 'paper';
        const curSrc = isPaper ? settings.paperTradeSource : settings.liveTradeSource;
        const setSrc = (next: TradeExecutionSource) =>
          onUpdateSettings((prev) => ({
            ...prev,
            ...(prev.executionMode === 'paper' ? { paperTradeSource: next } : { liveTradeSource: next }),
            risk: {
              ...prev.risk,
              autoExecuteAiSignals: next === 'ai_only' || next === 'both',
              autoExecuteChannelSignals: next === 'channel_only' || next === 'both',
            },
          }));
        const aiSum = getBrainSummary(brain);
        const aiNetPnl = brain.grossProfitUsdt - brain.grossLossUsdt;
        const aiOpen = signals.filter((s) => isSignalOpen(s) && s.source === 'ai').length;
        const openByCh: Record<string, number> = {};
        for (const s of signals) {
          if (isSignalOpen(s) && s.source !== 'ai' && s.channelName) {
            openByCh[s.channelName] = (openByCh[s.channelName] ?? 0) + 1;
          }
        }
        return (
          <>
            <section className="glass-elevated space-y-2.5 rounded-2xl p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-violet-400" />
                  <div>
                    <div className="text-xs font-bold text-white">باز کردن همه سیگنال‌های کانال (بدون فیلتر AI)</div>
                    <div className="text-[10px] text-slate-400">
                      حتی اگر Fort AI امتیاز پایین بدهد، سیگنال کانال باز و جداگانه پایش می‌شود تا برآیند واقعی کانال مشخص شود (نتیجه در آمار AI حساب نمی‌شود).
                    </div>
                  </div>
                </div>
                <button
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      risk: {
                        ...prev.risk,
                        channelOpenAllWithoutFilter: !prev.risk.channelOpenAllWithoutFilter,
                      },
                    }))
                  }
                  className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold ${
                    settings.risk.channelOpenAllWithoutFilter
                      ? 'bg-violet-500 text-white'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {settings.risk.channelOpenAllWithoutFilter ? 'فعال' : 'فقط تأیید AI'}
                </button>
              </div>

              <div className="border-t border-slate-800/80 pt-2">
                <div className="mb-1 text-[10px] font-semibold text-slate-300">
                  حالت فعلی ({isPaper ? 'دمو' : `زنده روی ${settings.exchange.toUpperCase()}`}) — کدام سیگنال‌ها خودکار باز شوند؟
                </div>
                <div className="grid grid-cols-4 gap-1 text-[10px]">
                  {(
                    [
                      ['ai_only', 'فقط AI'],
                      ['channel_only', 'فقط کانال'],
                      ['both', 'هر دو'],
                      ['off', 'خاموش'],
                    ] as const
                  ).map(([id, lbl]) => (
                    <button
                      key={id}
                      onClick={() => setSrc(id)}
                      className={`rounded-lg py-1.5 font-bold transition ${
                        curSrc === id
                          ? isPaper
                            ? 'bg-teal-400 text-slate-950'
                            : 'bg-rose-500 text-white'
                          : 'bg-slate-900 text-slate-400'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* 4. Head-to-Head Comparison: Fort AI vs Every Channel */}
            <section className="glass-card rounded-2xl p-4">
              <h2 className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <Trophy className="h-4 w-4 text-amber-400" />
                مقایسه Fort AI با هر کانال (آمار کاملاً جداگانه)
              </h2>
              <p className="mb-3 text-[10px] text-slate-400">
                برآیند کانال‌ها هرگز روی امتیاز یا یادگیری ربات اثر نمی‌گذارد.
              </p>

              {/* Pinned Fort AI Benchmark Row */}
              <div className="mb-2.5 rounded-xl border border-teal-500/35 bg-teal-500/10 px-3 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 font-extrabold text-teal-100">
                      <span>🤖 ربات Fort AI (معیار)</span>
                      <span className="ltr-num rounded bg-teal-500/20 px-1.5 py-0.5 text-[9px]">v{brain.generation}</span>
                    </div>
                    <div className="text-[10px] text-teal-200/80">
                      بسته: {aiSum.decided} ({brain.wins} برد / {brain.losses} ضرر) · دقت: {aiSum.decided > 0 ? `${aiSum.winRatePct.toFixed(0)}%` : '—'} · PF: {aiSum.decided > 0 ? aiSum.profitFactor.toFixed(2) : '—'} · باز: {aiOpen}
                    </div>
                  </div>
                  <div className="text-left">
                    <div className={`ltr-num font-black ${brain.totalR >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {formatR(brain.totalR)}
                    </div>
                    <div className="ltr-num text-[10px] text-slate-300">
                      {formatUsdt(aiNetPnl, true)}
                    </div>
                  </div>
                </div>
              </div>

              {leaderboard.length === 0 ? (
                <div className="text-[11px] text-slate-400">
                  هنوز سیگنالی از کانال‌ها بسته نشده است. به محض بسته‌شدن سیگنال‌های کانال بله یا تلگرام، برآیند واقعی و مقایسه با Fort AI اینجا نمایش داده می‌شود.
                </div>
              ) : (
                <div className="space-y-2">
                  {leaderboard.map((ch) => {
                    const decided = ch.wins + ch.losses;
                    const wr = decided > 0 ? Math.round((ch.wins / decided) * 100) : 0;
                    const gp = ch.grossProfitUsdt ?? Math.max(0, ch.totalPnlUsdt);
                    const gl = ch.grossLossUsdt ?? Math.max(0, -ch.totalPnlUsdt);
                    const pf = gl > 0 ? gp / gl : gp > 0 ? 9.99 : 0;
                    const chExpR = decided > 0 ? ch.totalR / decided : 0;
                    const aiExpR = aiSum.decided > 0 ? brain.totalR / aiSum.decided : 0;
                    const diffR = chExpR - aiExpR;
                    const canCompare = decided > 0 && aiSum.decided > 0;
                    const appN = (ch.aiApprovedWins ?? 0) + (ch.aiApprovedLosses ?? 0);
                    const rejN = (ch.aiRejectedWins ?? 0) + (ch.aiRejectedLosses ?? 0);
                    return (
                      <div
                        key={ch.name}
                        className="rounded-xl border border-slate-800 bg-slate-900/75 px-3 py-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-white">{ch.name}</span>
                              {canCompare && (
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold ${
                                    diffR > 0.05
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : diffR < -0.05
                                        ? 'bg-rose-500/20 text-rose-300'
                                        : 'bg-slate-800 text-slate-300'
                                  }`}
                                >
                                  {diffR > 0.05 ? 'بهتر از AI' : diffR < -0.05 ? 'ضعیف‌تر از AI' : 'برابر با AI'}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              بسته: {decided} ({ch.wins} برد / {ch.losses} ضرر) · دقت: {wr}% · PF: {decided > 0 ? pf.toFixed(2) : '—'} · باز: {openByCh[ch.name] ?? 0}
                            </div>
                          </div>
                          <div className="text-left">
                            <div className={`ltr-num font-bold ${ch.totalR >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                              {formatR(ch.totalR)}
                            </div>
                            <div className="ltr-num text-[10px] text-slate-400">
                              {formatUsdt(ch.totalPnlUsdt, true)}
                            </div>
                          </div>
                        </div>
                        {(appN > 0 || rejN > 0) && (
                          <div className="mt-1.5 flex flex-wrap gap-2 border-t border-slate-800/80 pt-1.5 text-[9px]">
                            <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-200">
                              تأییدشده توسط AI: {ch.aiApprovedWins ?? 0} برد / {ch.aiApprovedLosses ?? 0} ضرر ({formatR(ch.aiApprovedR ?? 0)})
                            </span>
                            <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-200">
                              ردشده توسط AI: {ch.aiRejectedWins ?? 0} برد / {ch.aiRejectedLosses ?? 0} ضرر ({formatR(ch.aiRejectedR ?? 0)})
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        );
      })()}
    </div>
  );
}
