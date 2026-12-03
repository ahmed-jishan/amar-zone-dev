package com.selfsync.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.util.Calendar;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "AzanNative")
public class AzanNativePlugin extends Plugin {
    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("selfsync_native_azan", Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void replace(PluginCall call) {
        try {
            JSONArray items = call.getArray("items");
            if (items == null) throw new IllegalArgumentException("Missing prayer alarms");
            call.resolve(reconcile(getContext(), items, call.getString("quietStart"), call.getString("quietEnd")));
        } catch (Exception error) {
            call.reject("Could not replace prayer alarms", error);
        }
    }

    private static PendingIntent alarm(Context context, JSONObject item, int flags) {
        String id = item.optString("id");
        Intent intent = new Intent(context, AzanReceiver.class);
        if (id.startsWith("prayer:")) intent.setData(Uri.fromParts("selfsync-prayer", id, null));
        intent.putExtra("azan_id", id);
        intent.putExtra("azan_time", item.optLong("time"));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, id.hashCode(), intent, flags);
    }

    static synchronized JSObject reconcile(Context context, JSONArray requested, String quietStart, String quietEnd) throws Exception {
        SharedPreferences storage = prefs(context);
        JSONArray previous = new JSONArray(storage.getString("schedule", "[]"));
        JSONArray next = new JSONArray();
        long now = System.currentTimeMillis();
        for (int i = 0; i < requested.length(); i++) {
            JSONObject item = requested.optJSONObject(i);
            if (item == null || item.optLong("time") <= now) continue;
            String id = item.optString("id");
            if (id.matches("prayer:\\d{4}-\\d{2}-\\d{2}:(fajr|dhuhr|asr|maghrib|isha):(azan|reminder)")
                    && id.endsWith(":" + item.optString("kind"))) next.put(item);
        }
        // Persist authorization *before* changing OS alarms; removed or superseded intents cannot play.
        if (!storage.edit().putString("schedule", next.toString()).putString("quietStart", quietStart)
                .putString("quietEnd", quietEnd).commit()) throw new IOException("Prayer alarm storage unavailable");
        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) throw new IllegalStateException("Alarm service unavailable");
        for (int i = 0; i < previous.length(); i++) {
            JSONObject item = previous.optJSONObject(i);
            if (item == null) continue;
            PendingIntent pending = alarm(context, item, PendingIntent.FLAG_NO_CREATE);
            if (pending != null) { manager.cancel(pending); pending.cancel(); }
        }

        String status = "ready";
        JSONArray armed = new JSONArray();
        Set<String> blockedKinds = new LinkedHashSet<>();
        if (next.length() > 0 && !NotificationManagerCompat.from(context).areNotificationsEnabled()) status = "permission";
        else if (next.length() > 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !manager.canScheduleExactAlarms()) status = "exact";
        else {
            for (int i = 0; i < next.length(); i++) {
                JSONObject item = next.getJSONObject(i);
                String kind = item.getString("kind");
                if (!AzanReceiver.channelEnabled(context, kind)) {
                    status = "channel";
                    blockedKinds.add(kind);
                    continue;
                }
                long at = item.getLong("time");
                if (at <= System.currentTimeMillis()) continue;
                PendingIntent pending = alarm(context, item, PendingIntent.FLAG_UPDATE_CURRENT);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
                else manager.setExact(AlarmManager.RTC_WAKEUP, at, pending);
                // Receipt for registration, not for notification delivery or playback.
                armed.put(new JSONObject().put("id", item.getString("id")).put("time", at));
            }
        }
        JSObject result = new JSObject();
        result.put("status", status);
        result.put("count", armed.length());
        result.put("armed", armed);
        result.put("blockedKinds", new JSONArray(blockedKinds));
        return result;
    }

    static synchronized void restore(Context context) throws Exception {
        SharedPreferences storage = prefs(context);
        String raw = storage.getString("schedule", null);
        if (raw != null) reconcile(context, new JSONArray(raw), storage.getString("quietStart", null), storage.getString("quietEnd", null));
    }

    static synchronized JSONObject consume(Context context, String id, long at) throws JSONException {
        SharedPreferences storage = prefs(context);
        JSONArray items = new JSONArray(storage.getString("schedule", "[]"));
        long now = System.currentTimeMillis();
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            if (id == null || !id.startsWith("prayer:") || !id.equals(item.optString("id")) || at != item.optLong("time") || now < at) continue;
            items.remove(i);
            if (!storage.edit().putString("schedule", items.toString()).commit() || now - at >= 300000) return null;
            String start = storage.getString("quietStart", null), end = storage.getString("quietEnd", null);
            if (start != null && end != null) {
                Calendar clock = Calendar.getInstance();
                String wall = String.format(Locale.US, "%02d:%02d", clock.get(Calendar.HOUR_OF_DAY), clock.get(Calendar.MINUTE));
                boolean afterStart = wall.compareTo(start) >= 0, beforeEnd = wall.compareTo(end) < 0;
                if (start.compareTo(end) < 0 ? afterStart && beforeEnd : afterStart || beforeEnd) return null;
            }
            return item;
        }
        return null;
    }
}
