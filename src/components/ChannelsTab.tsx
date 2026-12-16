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
  AppSettings,
  ChannelStats,
  ChannelVerification,
  ParsedChannelSignal,
} from '../types/trading';
import { parseChannelSignal } from '../engine/signalParser';
import {
  isAndroidNative,
  openNotificationListenerSettings,
} from '../services/nativeBridge';
import { testBaleBot, testTelegramBot } from '../services/telegram';
import { formatPrice, formatR, formatUsdt } from '../utils/format';

interface ChannelsTabProps {
  settings: AppSettings;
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
          متن سیگنال هر کانالی (بله، تلگرام و...) را اینجا پیست کنید تا Fort AI آن را استخراج کرده، با ۱۲ ماژول تحلیل بررسی کند و تأیید یا رد نماید.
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

      {/* Auto-execute channel rule toggle */}
      <section className="glass-elevated flex items-center justify-between gap-3 rounded-2xl p-3.5">
        <div className="flex items-start gap-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <div className="text-xs font-bold text-white">باز کردن خودکار سیگنال‌های کانال تأییدشده</div>
            <div className="text-[10px] text-slate-400">
              فقط اگر امتیاز Fort AI حداقل {settings.risk.minChannelAiScore} و SL معتبر باشد اجرا می‌شود.
            </div>
          </div>
        </div>
        <button
          onClick={() =>
            onUpdateSettings((prev) => ({
              ...prev,
              risk: { ...prev.risk, autoExecuteChannelSignals: !prev.risk.autoExecuteChannelSignals },
            }))
          }
          className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold ${
            settings.risk.autoExecuteChannelSignals
              ? 'bg-emerald-500 text-slate-950'
              : 'bg-slate-800 text-slate-300'
          }`}
        >
          {settings.risk.autoExecuteChannelSignals ? 'فعال' : 'غیرفعال'}
        </button>
      </section>

      {/* 4. Channel Accuracy Leaderboard */}
      <section className="glass-card rounded-2xl p-4">
        <h2 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-slate-200">
          <Trophy className="h-4 w-4 text-amber-400" />
          رتبه‌بندی دقت کانال‌های متصل
        </h2>
        {leaderboard.length === 0 ? (
          <div className="text-[11px] text-slate-400">
            هنوز سیگنالی از کانال‌ها بسته نشده است. پس از بسته‌شدن، نرخ برد و سود هر کانال جداگانه اینجا ثبت می‌شود.
          </div>
        ) : (
          <div className="space-y-2">
            {leaderboard.map((ch) => {
              const wr = ch.wins + ch.losses > 0 ? Math.round((ch.wins / (ch.wins + ch.losses)) * 100) : 0;
              return (
                <div
                  key={ch.name}
                  className="flex items-center justify-between rounded-xl bg-slate-900/75 px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-white">{ch.name}</div>
                    <div className="text-[10px] text-slate-400">
                      کل: {ch.total} · برد: {ch.wins} · ضرر: {ch.losses} · دقت: {wr}%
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
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
