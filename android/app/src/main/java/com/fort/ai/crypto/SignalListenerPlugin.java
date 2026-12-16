package com.fort.ai.crypto;

import android.content.Intent;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "SignalListener")
public class SignalListenerPlugin extends Plugin {

    @Override
    public void load() {
        SignalNotificationListener.setLiveCallback(payload -> {
            try {
                JSObject data = JSObject.fromJSONObject(payload);
                notifyListeners("signalNotificationReceived", data, true);
            } catch (JSONException ignored) {
                // ignore
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        SignalNotificationListener.setLiveCallback(null);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void isPermissionGranted(PluginCall call) {
        Set<String> enabled = NotificationManagerCompat.getEnabledListenerPackages(getContext());
        boolean granted = enabled.contains(getContext().getPackageName());
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void openPermissionSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void configure(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Set<String> packages = new HashSet<>();
        Set<String> keywords = new HashSet<>();

        JSArray pkgArr = call.getArray("packages");
        if (pkgArr != null) {
            for (int i = 0; i < pkgArr.length(); i++) {
                String p = pkgArr.optString(i, "").trim();
                if (!p.isEmpty()) packages.add(p);
            }
        }

        JSArray kwArr = call.getArray("keywords");
        if (kwArr != null) {
            for (int i = 0; i < kwArr.length(); i++) {
                String k = kwArr.optString(i, "").trim();
                if (!k.isEmpty()) keywords.add(k);
            }
        }

        SignalNotificationListener.saveConfig(getContext(), enabled, packages, keywords);
        call.resolve();
    }

    @PluginMethod
    public void getPendingNotifications(PluginCall call) {
        JSONArray pending = SignalNotificationListener.readPending(getContext());
        JSArray out = new JSArray();
        for (int i = 0; i < pending.length(); i++) {
            JSONObject obj = pending.optJSONObject(i);
            if (obj != null) {
                try {
                    out.put(JSObject.fromJSONObject(obj));
                } catch (JSONException ignored) {
                    // ignore
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("items", out);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearPendingNotifications(PluginCall call) {
        SignalNotificationListener.clearPending(getContext());
        call.resolve();
    }
}
