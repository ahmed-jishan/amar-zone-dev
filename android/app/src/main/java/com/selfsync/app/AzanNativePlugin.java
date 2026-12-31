package com.selfsync.app;

import android.content.Context;
import android.media.AudioManager;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

@CapacitorPlugin(name = "AzanNative")
public class AzanNativePlugin extends Plugin {
    @PluginMethod
    public void replacePlan(PluginCall call) {
        try { call.resolve(AzanAlarms.replace(getContext(), call.getData())); }
        catch (Exception error) { call.reject("Could not replace prayer alarms", error); }
    }

    @PluginMethod
    public void readMarks(PluginCall call) {
        call.resolve(AzanAlarms.readMarks(getContext()));
    }

    @PluginMethod
    public void clearMarks(PluginCall call) {
        try {
            AzanAlarms.clearMarks(getContext(), call.getData().getJSONArray("ids"));
            call.resolve();
        } catch (Exception error) { call.reject("Could not clear prayer marks", error); }
    }

    @PluginMethod
    public void refresh(PluginCall call) {
        try { call.resolve(AzanAlarms.refresh(getContext(), false)); }
        catch (Exception error) { call.reject("Could not confirm prayer alarms", error); }
    }

    /** Plays the Azan through the same player and notification as a real alert, so it can be tried in advance. */
    @PluginMethod
    public void testAzan(PluginCall call) {
        try {
            if (!NotificationManagerCompat.from(getContext()).areNotificationsEnabled() || !AzanReceiver.channelEnabled(getContext(), "azan")) {
                call.reject("Azan notifications are off");
                return;
            }
            boolean bn = "bn".equals(call.getString("language"));
            long now = System.currentTimeMillis();
            String day = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(now));
            AzanPlayerService.start(getContext(), new AzanSchedule.Event("prayer:" + day + ":dhuhr:azan", now - now % 60_000L,
                    "azan", bn ? "আজান" : "Azan", "12:00"), bn, true);
            AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            call.resolve(new JSObject().put("muted", audio.getStreamVolume(AudioManager.STREAM_ALARM) == 0));
        } catch (Exception error) { call.reject("Could not play the Azan", error); }
    }
}
