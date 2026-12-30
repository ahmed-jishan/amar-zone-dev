package com.selfsync.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class AzanAlarms {
    static final String DUE = "com.selfsync.app.AZAN_DUE";
    static final Executor RECEIVER = Executors.newSingleThreadExecutor();
    private static final int MAX_PLAN_CHARS = 1_000_000;
    private static String cachedRaw;
    private static AzanSchedule cachedPlan;

    private AzanAlarms() {}

    static synchronized JSObject replace(Context context, JSONObject payload) throws Exception {
        AzanSchedule plan = decode(payload, false);
        if (plan.coverage != null) plan.coverage.validateNew(System.currentTimeMillis());
        // Commit the new authorization before touching AlarmManager. Old intents cannot deliver
        // an event removed from the plan or scheduled for a different instant.
        savePlan(context, payload.toString(), plan);
        return armAndShow(context, plan, false);
    }

    static synchronized JSObject refresh(Context context, boolean resetDue) throws Exception {
        return armAndShow(context, loadPlan(context), resetDue);
    }

    /** The next alert the plan would deliver, or null. Does not arm or consume anything. */
    static synchronized AzanSchedule.Event upcoming(Context context) throws Exception {
        List<AzanSchedule.Event> next = loadPlan(context).next(System.currentTimeMillis(), TimeZone.getDefault(),
                state(context).getAll(), Collections.emptySet(), 1);
        return next.isEmpty() ? null : next.get(0);
    }

    private static JSObject armAndShow(Context context, AzanSchedule plan, boolean resetDue) throws Exception {
        try { return arm(context, plan, resetDue); }
        finally { PrayerWidget.refresh(context); }
    }

    static synchronized void fire(Context context, String id, long at) throws Exception {
        SharedPreferences storage = state(context);
        Long armedAt = readArmed(storage).get(id);
        if (armedAt == null || at != armedAt) return;
        AzanSchedule plan = loadPlan(context);
        try {
            AzanSchedule.Event event = plan.match(id, at);
            long now = System.currentTimeMillis();
            if (event != null && now >= at && !event.consumed(storage.getAll())) {
                // Mark even a muted or late dispatch consumed, before asking Android to post.
                commit(storage.edit().putString(event.slot, event.date));
                if (plan.canDeliver(event, System.currentTimeMillis(), TimeZone.getDefault())) {
                    AzanReceiver.post(context, event, plan.coverage);
                }
            }
        } finally {
            armAndShow(context, plan, false);
        }
    }

    /** Answers wait here until the app is open and unlocked. They hold only a prayer name and date. */
    private static SharedPreferences marks(Context context) {
        return context.getSharedPreferences("selfsync_prayer_marks", Context.MODE_PRIVATE);
    }

    static synchronized void mark(Context context, String id) throws IOException {
        if (!AzanSchedule.markable(id)) throw new IllegalArgumentException("Invalid prayer mark");
        commit(marks(context).edit().putBoolean(id, true));
    }

    static synchronized JSObject readMarks(Context context) {
        JSObject result = new JSObject();
        result.put("ids", new JSONArray(marks(context).getAll().keySet()));
        return result;
    }

    static synchronized void clearMarks(Context context, JSONArray ids) throws Exception {
        SharedPreferences.Editor edit = marks(context).edit();
        for (int i = 0; i < ids.length(); i++) edit.remove(ids.getString(i));
        commit(edit);
    }

    /** Turning prayer alerts off empties the plan; quiet hours still apply to a repeat. */
    static synchronized boolean mayRemindAgain(Context context) throws Exception {
        AzanSchedule plan = loadPlan(context);
        return !plan.events.isEmpty() && !plan.quiet(System.currentTimeMillis(), TimeZone.getDefault());
    }

    static void remindAgain(Context context, PendingIntent reminder) {
        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) throw new IllegalStateException("Alarm service unavailable");
        long at = System.currentTimeMillis() + 600_000L;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) manager.setExact(AlarmManager.RTC_WAKEUP, at, reminder);
        else if (exactAllowed(manager)) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, reminder);
        else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, reminder);
    }

    private static JSObject arm(Context context, AzanSchedule plan, boolean resetDue) throws Exception {
        SharedPreferences storage = state(context);
        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) throw new IllegalStateException("Alarm service unavailable");
        retireLegacy(context, manager, storage);
        Map<String, Long> previous = readArmed(storage);
        Map<String, Long> wanted = new LinkedHashMap<>();
        Set<String> blocked = new LinkedHashSet<>();
        Map<String, ?> history = storage.getAll();
        long now = System.currentTimeMillis();
        TimeZone deviceZone = TimeZone.getDefault();
        boolean future = !plan.next(now, deviceZone, history, Collections.emptySet(), 1).isEmpty();
        String status = future ? "ready" : "empty";
        if ((future || !previous.isEmpty()) && !NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            if (future) status = "permission";
        } else if ((future || !previous.isEmpty()) && !exactAllowed(manager)) {
            if (future) status = "exact";
        } else {
            if (future) {
                for (String kind : new String[] { "azan", "reminder" }) {
                    String other = "azan".equals(kind) ? "reminder" : "azan";
                    if (!plan.next(now, deviceZone, history, Collections.singleton(other), 1).isEmpty()
                            && !AzanReceiver.channelEnabled(context, kind)) blocked.add(kind);
                }
                if (!blocked.isEmpty()) status = "channel";
            }
            // Keep still-valid broadcasts already in flight, e.g. two different prayers sharing
            // an instant. Recovery after boot/clock changes starts strictly in the future.
            if (!resetDue) for (Map.Entry<String, Long> ref : previous.entrySet()) {
                AzanSchedule.Event event = plan.match(ref.getKey(), ref.getValue());
                if (event != null && !event.consumed(history) && !blocked.contains(event.kind)
                        && plan.canDeliver(event, now, deviceZone)) wanted.put(event.id, event.time);
            }
            for (AzanSchedule.Event event : plan.next(now, deviceZone, history, blocked, AzanSchedule.WINDOW - wanted.size())) {
                wanted.put(event.id, event.time);
            }
        }

        // Persist the bounded list before registering it so a receiver after process death can
        // authorize any intent that made it to AlarmManager. A UI receipt is issued only after setExact succeeds.
        writeArmed(storage, wanted);
        for (Map.Entry<String, Long> ref : previous.entrySet()) {
            if (!ref.getValue().equals(wanted.get(ref.getKey()))) cancel(context, manager, ref.getKey(), ref.getValue(), false);
        }
        Map<String, Long> tracked = new LinkedHashMap<>();
        JSONArray armed = new JSONArray();
        try {
            for (Map.Entry<String, Long> ref : wanted.entrySet()) {
                String id = ref.getKey();
                long at = ref.getValue();
                if (at <= System.currentTimeMillis()) {
                    if (!resetDue && ref.getValue().equals(previous.get(id))) tracked.put(id, at);
                    continue;
                }
                PendingIntent pending = pending(context, id, at, PendingIntent.FLAG_UPDATE_CURRENT, false);
                AzanSchedule.Event event = plan.match(id, at);
                // An explicitly enabled Azan should not be postponed behind a preceding Doze reminder.
                if (event != null && "azan".equals(event.kind)) manager.setAlarmClock(new AlarmManager.AlarmClockInfo(at, AzanReceiver.openApp(context)), pending);
                else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
                else manager.setExact(AlarmManager.RTC_WAKEUP, at, pending);
                tracked.put(id, at);
                armed.put(new JSONObject().put("id", id).put("time", at));
            }
        } catch (SecurityException race) {
            for (Map.Entry<String, Long> ref : wanted.entrySet()) cancel(context, manager, ref.getKey(), ref.getValue(), false);
            writeArmed(storage, Collections.emptyMap());
            if (exactAllowed(manager)) throw race;
            status = "exact";
            blocked.clear();
            armed = new JSONArray();
            tracked.clear();
        }
        writeArmed(storage, tracked);
        JSObject result = new JSObject();
        result.put("status", status);
        result.put("count", armed.length());
        result.put("armed", armed);
        result.put("blockedKinds", new JSONArray(blocked));
        if (plan.coverage != null) result.put("coverage", new JSONObject().put("from", plan.coverage.from)
                .put("through", plan.coverage.through).put("timezone", plan.coverage.timezone).put("language", plan.coverage.language));
        return result;
    }

    private static boolean exactAllowed(AlarmManager manager) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager.canScheduleExactAlarms();
    }

    private static PendingIntent pending(Context context, String id, long at, int flags, boolean legacy) {
        Intent intent = new Intent(context, AzanReceiver.class)
                .setData(Uri.fromParts("selfsync-prayer", legacy ? id : id + "@" + at, null));
        if (!legacy) intent.setAction(DUE).putExtra("azan_id", id).putExtra("azan_time", at);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, legacy ? id.hashCode() : 0, intent, flags);
    }

    private static void cancel(Context context, AlarmManager manager, String id, long at, boolean legacy) {
        PendingIntent pending = pending(context, id, at, PendingIntent.FLAG_NO_CREATE, legacy);
        if (pending != null) { manager.cancel(pending); pending.cancel(); }
    }

    private static SharedPreferences state(Context context) {
        return context.getSharedPreferences("selfsync_native_azan", Context.MODE_PRIVATE);
    }

    private static SharedPreferences plans(Context context) {
        // Keep the annual payload separate so consuming/refilling one alarm writes only small state.
        return context.getSharedPreferences("selfsync_native_azan_plan", Context.MODE_PRIVATE);
    }

    private static void savePlan(Context context, String raw, AzanSchedule plan) throws IOException {
        if (raw.length() > MAX_PLAN_CHARS) throw new IllegalArgumentException("Prayer plan is too large");
        SharedPreferences storage = plans(context);
        if (!raw.equals(storage.getString("plan", null))) commit(storage.edit().putString("plan", raw));
        cachedRaw = raw;
        cachedPlan = plan;
    }

    private static AzanSchedule loadPlan(Context context) throws Exception {
        String raw = plans(context).getString("plan", null);
        if (raw != null) {
            if (raw.length() > MAX_PLAN_CHARS) throw new IllegalArgumentException("Saved prayer plan is too large");
            if (!raw.equals(cachedRaw)) {
                JSONObject saved = new JSONObject(raw);
                cachedPlan = decode(saved, saved.optBoolean("legacy"));
                cachedRaw = raw;
            }
            return cachedPlan;
        }

        SharedPreferences storage = state(context);
        String legacy = storage.getString("schedule", null);
        if (legacy == null) return new AzanSchedule(null, Collections.emptyList(), null, null);
        JSONObject migrated = new JSONObject().put("legacy", true).put("items", new JSONArray());
        AzanSchedule plan;
        try {
            if (legacy.length() > 30_000) throw new IllegalArgumentException("Legacy prayer plan is too large");
            migrated.put("items", new JSONArray(legacy)).put("quietStart", storage.getString("quietStart", null))
                    .put("quietEnd", storage.getString("quietEnd", null));
            plan = decode(migrated, true);
        } catch (IllegalArgumentException | JSONException invalid) {
            Log.w("PrayerAlarms", "Discarding invalid legacy prayer data");
            migrated = new JSONObject().put("items", new JSONArray());
            plan = decode(migrated, false);
        }
        savePlan(context, migrated.toString(), plan);
        return plan;
    }

    private static void retireLegacy(Context context, AlarmManager manager, SharedPreferences storage) throws IOException {
        String raw = storage.getString("schedule", null);
        if (raw == null) return;
        if (raw.length() <= 30_000) try {
            JSONArray items = new JSONArray(raw);
            for (int i = 0; i < Math.min(items.length(), AzanSchedule.MAX_LEGACY_EVENTS); i++) {
                JSONObject item = items.optJSONObject(i);
                String id = item == null ? "" : item.optString("id");
                if (id.startsWith("prayer:") && id.length() <= 48) cancel(context, manager, id, 0, true);
            }
        } catch (JSONException ignored) { /* Invalid legacy intents are no longer authorized. */ }
        commit(storage.edit().remove("schedule").remove("quietStart").remove("quietEnd"));
    }

    private static Map<String, Long> readArmed(SharedPreferences storage) throws JSONException {
        String raw = storage.getString("armed", "{}");
        if (raw.length() > 1024) throw new IllegalArgumentException("Invalid prayer window");
        JSONObject saved = new JSONObject(raw);
        if (saved.length() > AzanSchedule.WINDOW) throw new IllegalArgumentException("Invalid prayer window");
        Map<String, Long> entries = new LinkedHashMap<>();
        java.util.Iterator<String> ids = saved.keys();
        while (ids.hasNext()) {
            String id = ids.next();
            entries.put(id, timestamp(saved, id));
        }
        return entries;
    }

    private static void writeArmed(SharedPreferences storage, Map<String, Long> armed) throws IOException {
        String raw = new JSONObject(armed).toString();
        if (!raw.equals(storage.getString("armed", "{}"))) commit(storage.edit().putString("armed", raw));
    }

    private static AzanSchedule decode(JSONObject data, boolean legacy) throws JSONException {
        JSONArray items = data.getJSONArray("items");
        AzanSchedule.Coverage coverage = null;
        if (!data.isNull("coverage")) {
            JSONObject c = data.getJSONObject("coverage");
            coverage = new AzanSchedule.Coverage(text(c, "from"), text(c, "through"), text(c, "timezone"), text(c, "language"));
        }
        if (items.length() > (legacy ? AzanSchedule.MAX_LEGACY_EVENTS : AzanSchedule.MAX_EVENTS)
                || (!legacy && items.length() > 0 && coverage == null)) throw new IllegalArgumentException("Invalid prayer plan size");
        List<AzanSchedule.Event> events = new ArrayList<>(items.length());
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            events.add(new AzanSchedule.Event(text(item, "id"), timestamp(item, "time"), text(item, "kind"),
                    text(item, "label"), text(item, "timeString")));
        }
        return new AzanSchedule(coverage, events, data.isNull("quietStart") ? null : text(data, "quietStart"),
                data.isNull("quietEnd") ? null : text(data, "quietEnd"));
    }

    private static String text(JSONObject item, String key) throws JSONException {
        Object value = item.get(key);
        if (!(value instanceof String)) throw new IllegalArgumentException("Invalid prayer text");
        return (String) value;
    }

    private static long timestamp(JSONObject item, String key) throws JSONException {
        Object value = item.get(key);
        if (!(value instanceof Integer || value instanceof Long)) throw new IllegalArgumentException("Invalid prayer timestamp");
        return ((Number) value).longValue();
    }

    private static void commit(SharedPreferences.Editor edit) throws IOException {
        if (!edit.commit()) throw new IOException("Prayer alarm storage unavailable");
    }
}
