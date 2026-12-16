package com.fort.ai.crypto;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

public class KeepAliveService extends Service {

    public static final String CHANNEL_SERVICE_ID = "fort_ai_keep_alive";
    public static final String CHANNEL_SIGNALS_ID = "fort_ai_signals";
    public static final int NOTIFICATION_ID = 4101;
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_BODY = "body";

    @Nullable
    private PowerManager.WakeLock wakeLock;

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannels();
        acquireWakeLock();
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        String title = "Fort AI فعال است";
        String body = "در حال پایش بازار کریپتو و بررسی SL/TP...";
        if (intent != null) {
            String t = intent.getStringExtra(EXTRA_TITLE);
            String b = intent.getStringExtra(EXTRA_BODY);
            if (t != null && !t.isEmpty()) title = t;
            if (b != null && !b.isEmpty()) body = b;
        }

        Notification notification = buildNotification(title, body);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (RuntimeException ignored) {
            // Gracefully avoid crashing if OS blocks foreground service start
        }

        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void ensureChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;

        NotificationChannel serviceChannel = new NotificationChannel(
            CHANNEL_SERVICE_ID,
            "سرویس پایش Fort AI",
            NotificationManager.IMPORTANCE_LOW
        );
        serviceChannel.setDescription("فعال نگه‌داشتن موتور تحلیل و پایش سیگنال‌های Fort AI");
        serviceChannel.setShowBadge(false);
        nm.createNotificationChannel(serviceChannel);

        NotificationChannel signalChannel = new NotificationChannel(
            CHANNEL_SIGNALS_ID,
            "هشدار سیگنال‌ها و SL/TP",
            NotificationManager.IMPORTANCE_HIGH
        );
        signalChannel.setDescription("اعلان سیگنال‌های جدید و برخورد به حد سود یا حد ضرر");
        nm.createNotificationChannel(signalChannel);
    }

    private Notification buildNotification(String title, String body) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        return new NotificationCompat.Builder(this, CHANNEL_SERVICE_ID)
            .setContentTitle(title)
            .setContentText(body)
            .setSmallIcon(R.drawable.ic_stat_fort)
            .setColor(0xFF14F1C6)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pendingIntent)
            .build();
    }

    private void acquireWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null && wakeLock == null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "FortAI::MarketMonitorLock");
                wakeLock.setReferenceCounted(false);
                // Bounded 6-hour wake lock to respect Android power policies; refreshed on restart
                wakeLock.acquire(6L * 60L * 60L * 1000L);
            }
        } catch (RuntimeException ignored) {
            // ignore
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (RuntimeException ignored) {
            // ignore
        } finally {
            wakeLock = null;
        }
    }
}
