import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { IncomingNotificationEvent } from '../types/trading';

interface KeepAlivePluginInterface {
  start(options: { title: string; body: string }): Promise<{ started: boolean }>;
  stop(): Promise<{ stopped: boolean }>;
  update(options: { title: string; body: string }): Promise<void>;
  setKeepScreenOn(options: { enabled: boolean }): Promise<void>;
}

interface SignalListenerPluginInterface {
  isPermissionGranted(): Promise<{ granted: boolean }>;
  openPermissionSettings(): Promise<void>;
  configure(options: { packages: string[]; keywords: string[]; enabled: boolean }): Promise<void>;
  getPendingNotifications(): Promise<{ items: IncomingNotificationEvent[] }>;
  clearPendingNotifications(): Promise<void>;
  addListener(
    eventName: 'signalNotificationReceived',
    listenerFunc: (event: IncomingNotificationEvent) => void
  ): Promise<PluginListenerHandle>;
}

const KeepAlive = registerPlugin<KeepAlivePluginInterface>('KeepAlive');
const SignalListener = registerPlugin<SignalListenerPluginInterface>('SignalListener');

let wakeLockSentinel: WakeLockSentinel | null = null;
let notifIdCounter = 100;

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function startKeepAlive(title: string, body: string): Promise<void> {
  if (isAndroidNative()) {
    try {
      await LocalNotifications.requestPermissions();
      await KeepAlive.start({ title, body });
    } catch {
      // Ignore if running without plugin permissions
    }
  }
}

export async function updateKeepAlive(title: string, body: string): Promise<void> {
  if (isAndroidNative()) {
    try {
      await KeepAlive.update({ title, body });
    } catch {
      // ignore
    }
  }
}

export async function stopKeepAlive(): Promise<void> {
  if (isAndroidNative()) {
    try {
      await KeepAlive.stop();
    } catch {
      // ignore
    }
  }
}

export async function setScreenWakeLock(enabled: boolean): Promise<void> {
  if (isAndroidNative()) {
    try {
      await KeepAlive.setKeepScreenOn({ enabled });
    } catch {
      // ignore
    }
    return;
  }

  // Web Wake Lock API fallback when open in mobile browser/PWA
  try {
    if (enabled && 'wakeLock' in navigator && !wakeLockSentinel) {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    } else if (!enabled && wakeLockSentinel) {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch {
    // Wake Lock requires visible HTTPS tab and user gesture on some browsers
  }
}

export async function checkNotificationListenerPermission(): Promise<boolean> {
  if (!isAndroidNative()) return false;
  try {
    const res = await SignalListener.isPermissionGranted();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

export async function openNotificationListenerSettings(): Promise<boolean> {
  if (!isAndroidNative()) return false;
  try {
    await SignalListener.openPermissionSettings();
    return true;
  } catch {
    return false;
  }
}

export async function configureNativeSignalListener(
  enabled: boolean,
  packages: string[],
  keywords: string[]
): Promise<void> {
  if (!isAndroidNative()) return;
  try {
    await SignalListener.configure({ enabled, packages, keywords });
  } catch {
    // ignore
  }
}

export async function drainPendingSignalNotifications(): Promise<IncomingNotificationEvent[]> {
  if (!isAndroidNative()) return [];
  try {
    const res = await SignalListener.getPendingNotifications();
    if (res.items && res.items.length > 0) {
      await SignalListener.clearPendingNotifications();
    }
    return res.items ?? [];
  } catch {
    return [];
  }
}

export async function subscribeSignalNotifications(
  handler: (event: IncomingNotificationEvent) => void
): Promise<() => void> {
  if (!isAndroidNative()) return () => {};
  try {
    const handle = await SignalListener.addListener('signalNotificationReceived', handler);
    return () => {
      handle.remove().catch(() => {});
    };
  } catch {
    return () => {};
  }
}

export async function sendAlertNotification(title: string, body: string): Promise<void> {
  if (isAndroidNative()) {
    try {
      notifIdCounter += 1;
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifIdCounter,
            title,
            body,
            channelId: 'fort_ai_signals',
          },
        ],
      });
    } catch {
      // ignore
    }
    return;
  }

  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification(title, { body, icon: '/icon.svg' });
    } catch {
      // ignore
    }
  }
}
