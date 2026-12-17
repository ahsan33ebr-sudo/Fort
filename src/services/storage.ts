import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import {
  DEFAULT_WATCHLIST,
  type AIBrainState,
  type AppSettings,
  type ChannelStats,
  type TrackedSignal,
} from '../types/trading';
import { createInitialBrain, migrateBrain } from '../engine/learner';

const KEYS = {
  settings: 'fort_ai_settings_v1',
  brain: 'fort_ai_brain_v1',
  signals: 'fort_ai_signals_v1',
  channels: 'fort_ai_channels_v1',
};

export const CURRENT_SETTINGS_VERSION = 4;

export const BALE_PACKAGE_ID = 'ir.nasim';

export const DEFAULT_ALLOWED_PACKAGES = [
  BALE_PACKAGE_ID, // بله (Bale Messenger)
  'org.telegram.messenger',
  'org.telegram.messenger.web',
  'org.thunderdog.challegram',
  'org.telegram.plus',
  'com.whatsapp',
  'com.discord',
];

export function createDefaultSettings(): AppSettings {
  return {
    settingsVersion: CURRENT_SETTINGS_VERSION,
    executionMode: 'paper',
    paperTradeSource: 'both',
    liveTradeSource: 'off',
    exchange: 'toobit',
    marketType: 'futures',
    dataSourceMode: 'auto',
    timeframe: '15m',
    watchlist: [...DEFAULT_WATCHLIST],
    scanIntervalSec: 45,
    autoScanEnabled: true,
    keepAliveEnabled: true,
    keepScreenOn: true,
    alertsEnabled: true,
    paperInitialBalance: 1000,
    risk: {
      riskPerTradePct: 1.5,
      maxOpenTrades: 3,
      maxDailyLossPct: 5,
      leverage: 3,
      minConfidence: 62,
      minRiskReward: 1.6,
      minSignalGrade: 'A',
      moveSlToBreakevenOnTp1: true,
      trailingAfterTp1: false,
      autoExecuteAiSignals: true,
      paperOpenAllSignals: true,
      paperOpenLowScore: true,
      autoExecuteChannelSignals: true,
      channelOpenAllWithoutFilter: true,
      minChannelAiScore: 68,
      feeRatePct: 0.05,
      slippagePct: 0.02,
      signalExpiryHours: 12,
    },
    credentials: {
      toobit: { apiKey: '', apiSecret: '', testnet: false },
      binance: { apiKey: '', apiSecret: '', testnet: true },
      bybit: { apiKey: '', apiSecret: '', testnet: true },
    },
    telegram: {
      enabled: false,
      botToken: '',
      channelFilter: '',
      lastUpdateId: 0,
    },
    bale: {
      enabled: false,
      botToken: '',
      channelFilter: '',
      lastUpdateId: 0,
    },
    notificationListener: {
      enabled: false,
      allowedPackages: [...DEFAULT_ALLOWED_PACKAGES],
      channelKeywords: [],
    },
  };
}

async function readRaw(key: string): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    const res = await Preferences.get({ key });
    return res.value;
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writeRaw(key: string, value: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Preferences.set({ key, value });
    return;
  }
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore quota errors
  }
}

export async function loadPersistedState(): Promise<{
  settings: AppSettings;
  brain: AIBrainState;
  signals: TrackedSignal[];
  channelStats: Record<string, ChannelStats>;
}> {
  const defaults = createDefaultSettings();
  let settings = defaults;
  let brain = createInitialBrain();
  let signals: TrackedSignal[] = [];
  let channelStats: Record<string, ChannelStats> = {};

  try {
    const rawSettings = await readRaw(KEYS.settings);
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings) as Partial<AppSettings>;
      const prevVersion = Number(parsed.settingsVersion ?? 1);
      settings = {
        ...defaults,
        ...parsed,
        settingsVersion: CURRENT_SETTINGS_VERSION,
        risk: { ...defaults.risk, ...(parsed.risk ?? {}) },
        credentials: {
          toobit: { ...defaults.credentials.toobit, ...(parsed.credentials?.toobit ?? {}) },
          binance: { ...defaults.credentials.binance, ...(parsed.credentials?.binance ?? {}) },
          bybit: { ...defaults.credentials.bybit, ...(parsed.credentials?.bybit ?? {}) },
        },
        telegram: { ...defaults.telegram, ...(parsed.telegram ?? {}) },
        bale: { ...defaults.bale, ...(parsed.bale ?? {}) },
        notificationListener: {
          ...defaults.notificationListener,
          ...(parsed.notificationListener ?? {}),
        },
        watchlist:
          Array.isArray(parsed.watchlist) && parsed.watchlist.length > 0
            ? parsed.watchlist
            : defaults.watchlist,
      };

      // Migrate v1 installs so Demo auto-opens every AI signal to learn from them
      if (prevVersion < 2) {
        if (settings.executionMode === 'paper') {
          settings.risk.autoExecuteAiSignals = true;
        }
        settings.risk.paperOpenAllSignals = true;
        settings.risk.minSignalGrade = settings.risk.minSignalGrade ?? 'A';
        if (settings.risk.minRiskReward < 1.55) settings.risk.minRiskReward = 1.6;
      }

      // Migrate v2 installs so Bale Messenger (ir.nasim) is included automatically
      if (prevVersion < 3) {
        if (!settings.notificationListener.allowedPackages.includes(BALE_PACKAGE_ID)) {
          settings.notificationListener.allowedPackages = [
            BALE_PACKAGE_ID,
            ...settings.notificationListener.allowedPackages,
          ];
        }
      }
      // Migrate v3 installs: enable separate AI/channel tracking, open-all channels in demo, and low-score test
      if (prevVersion < 4) {
        const hadAi = parsed.risk?.autoExecuteAiSignals ?? true;
        const hadCh = parsed.risk?.autoExecuteChannelSignals ?? false;
        settings.paperTradeSource = 'both';
        settings.liveTradeSource =
          settings.executionMode === 'live'
            ? hadAi && hadCh
              ? 'both'
              : hadAi
                ? 'ai_only'
                : hadCh
                  ? 'channel_only'
                  : 'off'
            : 'off';
        settings.risk.paperOpenLowScore = parsed.risk?.paperOpenLowScore ?? true;
        settings.risk.channelOpenAllWithoutFilter = parsed.risk?.channelOpenAllWithoutFilter ?? true;
        if (settings.executionMode === 'paper') {
          settings.risk.autoExecuteAiSignals = true;
          settings.risk.autoExecuteChannelSignals = true;
        }
      }
    }
  } catch {
    settings = defaults;
  }

  try {
    const rawBrain = await readRaw(KEYS.brain);
    if (rawBrain) {
      const parsed = JSON.parse(rawBrain) as Partial<AIBrainState>;
      brain = migrateBrain(parsed);
    }
  } catch {
    brain = createInitialBrain();
  }

  try {
    const rawSignals = await readRaw(KEYS.signals);
    if (rawSignals) {
      const parsed = JSON.parse(rawSignals);
      if (Array.isArray(parsed)) signals = parsed.slice(0, 400);
    }
  } catch {
    signals = [];
  }

  try {
    const rawCh = await readRaw(KEYS.channels);
    if (rawCh) {
      const parsed = JSON.parse(rawCh);
      if (parsed && typeof parsed === 'object') channelStats = parsed;
    }
  } catch {
    channelStats = {};
  }

  return { settings, brain, signals, channelStats };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await writeRaw(KEYS.settings, JSON.stringify(settings));
}

export async function saveBrain(brain: AIBrainState): Promise<void> {
  await writeRaw(KEYS.brain, JSON.stringify(brain));
}

export async function saveSignals(signals: TrackedSignal[]): Promise<void> {
  await writeRaw(KEYS.signals, JSON.stringify(signals.slice(0, 400)));
}

export async function saveChannelStats(stats: Record<string, ChannelStats>): Promise<void> {
  await writeRaw(KEYS.channels, JSON.stringify(stats));
}
