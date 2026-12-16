package com.fort.ai.crypto;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.view.WindowManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "KeepAlive")
public class KeepAlivePlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        String title = call.getString("title", "Fort AI فعال است");
        String body = call.getString("body", "در حال پایش بازار کریپتو...");
        Context ctx = getContext();
        Intent intent = new Intent(ctx, KeepAliveService.class);
        intent.putExtra(KeepAliveService.EXTRA_TITLE, title);
        intent.putExtra(KeepAliveService.EXTRA_BODY, body);
        boolean started = false;
        try {
            ContextCompat.startForegroundService(ctx, intent);
            started = true;
        } catch (RuntimeException ignored) {
            started = false;
        }
        JSObject ret = new JSObject();
        ret.put("started", started);
        call.resolve(ret);
    }

    @PluginMethod
    public void update(PluginCall call) {
        String title = call.getString("title", "Fort AI فعال است");
        String body = call.getString("body", "در حال پایش بازار کریپتو...");
        Context ctx = getContext();
        Intent intent = new Intent(ctx, KeepAliveService.class);
        intent.putExtra(KeepAliveService.EXTRA_TITLE, title);
        intent.putExtra(KeepAliveService.EXTRA_BODY, body);
        try {
            ctx.startService(intent);
        } catch (RuntimeException ignored) {
            // ignore
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context ctx = getContext();
        ctx.stopService(new Intent(ctx, KeepAliveService.class));
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        Boolean enabledVal = call.getBoolean("enabled", false);
        final boolean enabled = Boolean.TRUE.equals(enabledVal);
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                if (enabled) {
                    activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }
        call.resolve();
    }
}
