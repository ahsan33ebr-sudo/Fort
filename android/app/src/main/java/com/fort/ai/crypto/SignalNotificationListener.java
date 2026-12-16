package com.fort.ai.crypto;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import androidx.annotation.Nullable;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class SignalNotificationListener extends NotificationListenerService {

    public static final String PREFS_NAME = "fort_signal_listener_prefs";
    public static final String KEY_ENABLED = "enabled";
    public static final String KEY_PACKAGES = "packages";
    public static final String KEY_KEYWORDS = "keywords";
    public static final String KEY_PENDING = "pending_json";
    private static final int MAX_PENDING = 40;
    private static final Object QUEUE_LOCK = new Object();

    public interface LiveCallback {
        void onNotification(JSONObject payload);
    }

    @Nullable
    private static volatile LiveCallback liveCallback;

    public static void setLiveCallback(@Nullable LiveCallback cb) {
        liveCallback = cb;
    }

    public static void saveConfig(Context ctx, boolean enabled, Set<String> packages, Set<String> keywords) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs
            .edit()
            .putBoolean(KEY_ENABLED, enabled)
            .putStringSet(KEY_PACKAGES, new HashSet<>(packages))
            .putStringSet(KEY_KEYWORDS, new HashSet<>(keywords))
            .apply();
    }

    public static JSONArray readPending(Context ctx) {
        synchronized (QUEUE_LOCK) {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_PENDING, "[]");
            try {
                return new JSONArray(raw);
            } catch (JSONException e) {
                return new JSONArray();
            }
        }
    }

    public static void clearPending(Context ctx) {
        synchronized (QUEUE_LOCK) {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_PENDING, "[]").apply();
        }
    }

    private static void enqueuePending(Context ctx, JSONObject item) {
        synchronized (QUEUE_LOCK) {
            JSONArray arr = readPending(ctx);
            arr.put(item);
            JSONArray trimmed = arr;
            if (arr.length() > MAX_PENDING) {
                trimmed = new JSONArray();
                for (int i = arr.length() - MAX_PENDING; i < arr.length(); i++) {
                    trimmed.put(arr.opt(i));
                }
            }
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_PENDING, trimmed.toString()).apply();
        }
    }

    @Override
    public void onNotificationPosted(@Nullable StatusBarNotification sbn) {
        if (sbn == null || sbn.isOngoing()) return;
        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName())) return;

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_ENABLED, false)) return;

        Set<String> allowedPackages = prefs.getStringSet(KEY_PACKAGES, null);
        if (allowedPackages != null && !allowedPackages.isEmpty() && !allowedPackages.contains(pkg)) {
            return;
        }

        Notification notif = sbn.getNotification();
        if (notif == null || notif.extras == null) return;
        Bundle extras = notif.extras;

        String title = charSeqToString(extras.getCharSequence(Notification.EXTRA_TITLE));
        String bigText = charSeqToString(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        String shortText = charSeqToString(extras.getCharSequence(Notification.EXTRA_TEXT));
        String subText = charSeqToString(extras.getCharSequence(Notification.EXTRA_SUB_TEXT));
        String body = !bigText.isEmpty() ? bigText : shortText;

        if (body.length() < 6) return;

        Set<String> keywords = prefs.getStringSet(KEY_KEYWORDS, null);
        if (keywords != null && !keywords.isEmpty()) {
            String combinedLower = (title + " " + subText + " " + body).toLowerCase(Locale.ROOT);
            boolean matched = false;
            for (String kw : keywords) {
                if (kw != null && !kw.trim().isEmpty() && combinedLower.contains(kw.trim().toLowerCase(Locale.ROOT))) {
                    matched = true;
                    break;
                }
            }
            if (!matched) return;
        }

        JSONObject payload = new JSONObject();
        try {
            payload.put("packageName", pkg);
            payload.put("title", title);
            payload.put("text", body);
            payload.put("subText", subText);
            payload.put("timestamp", sbn.getPostTime());
        } catch (JSONException e) {
            return;
        }

        LiveCallback cb = liveCallback;
        if (cb != null) {
            cb.onNotification(payload);
        } else {
            enqueuePending(this, payload);
        }
    }

    private static String charSeqToString(@Nullable CharSequence cs) {
        return cs == null ? "" : cs.toString().trim();
    }
}
