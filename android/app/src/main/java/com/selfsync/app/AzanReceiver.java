package com.selfsync.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

public class AzanReceiver extends BroadcastReceiver {
    static final String PRAYED = "com.selfsync.app.AZAN_PRAYED";
    static final String SNOOZE = "com.selfsync.app.AZAN_SNOOZE";
    static final String SNOOZED = "com.selfsync.app.AZAN_SNOOZED";
    private static String channel(String kind) { return "selfsync_prayer_" + kind; }

    private static Uri sound(Context context, String kind) {
        return "azan".equals(kind) ? Uri.parse("android.resource://" + context.getPackageName() + "/raw/azan1") : Settings.System.DEFAULT_NOTIFICATION_URI;
    }

    static boolean channelEnabled(Context context, String kind) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return false;
        String id = channel(kind);
        NotificationChannel existing = manager.getNotificationChannel(id);
        if (existing == null) {
            NotificationChannel created = new NotificationChannel(id, "azan".equals(kind) ? "Prayer Azan" : "Pre-prayer reminders", NotificationManager.IMPORTANCE_HIGH);
            created.setSound(sound(context, kind), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
            manager.createNotificationChannel(created);
            existing = manager.getNotificationChannel(id);
        }
        return existing != null && existing.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (PRAYED.equals(action) || SNOOZE.equals(action) || SNOOZED.equals(action)) { respond(context, intent, action); return; }
        if (!AzanAlarms.DUE.equals(action)) return;
        String id = intent.getStringExtra("azan_id");
        if (id == null) return;
        long at = intent.getLongExtra("azan_time", 0);
        PendingResult pending = goAsync();
        AzanAlarms.RECEIVER.execute(() -> {
            try { AzanAlarms.fire(context, id, at); }
            catch (Exception error) { Log.w("PrayerAlarms", "Prayer alarm could not be processed", error); }
            finally { pending.finish(); }
        });
    }

    private void respond(Context context, Intent intent, String action) {
        PendingResult pending = goAsync();
        AzanAlarms.RECEIVER.execute(() -> {
            try {
                boolean bn = intent.getBooleanExtra("azan_bn", false);
                AzanSchedule.Event event = new AzanSchedule.Event(intent.getStringExtra("azan_id"), intent.getLongExtra("azan_time", 0),
                        "azan", intent.getStringExtra("azan_label"), intent.getStringExtra("azan_clock"));
                if (SNOOZED.equals(action)) {
                    if (AzanAlarms.mayRemindAgain(context)) post(context, event, bn, true);
                    return;
                }
                // Keep the notification when saving fails, so the choice is not silently lost.
                if (PRAYED.equals(action)) AzanAlarms.mark(context, event.id);
                else AzanAlarms.remindAgain(context, answer(context, event, bn, SNOOZED));
                NotificationManagerCompat.from(context).cancel(event.id, 1);
            } catch (Exception error) {
                Log.w("PrayerAlarms", "Prayer notification response could not be processed", error);
            } finally { pending.finish(); }
        });
    }

    private static PendingIntent answer(Context context, AzanSchedule.Event item, boolean bn, String action) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, 0, new Intent(context, AzanReceiver.class).setAction(action)
                .setData(Uri.fromParts("selfsync-prayer-answer", item.id, null)).putExtra("azan_id", item.id).putExtra("azan_time", item.time)
                .putExtra("azan_label", item.label).putExtra("azan_clock", item.timeString).putExtra("azan_bn", bn), flags);
    }

    static PendingIntent openApp(Context context) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(context, 1001, new Intent(context, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
    }

    static void post(Context context, AzanSchedule.Event item, AzanSchedule.Coverage coverage) {
        post(context, item, coverage != null && "bn".equals(coverage.language), false);
    }

    private static void post(Context context, AzanSchedule.Event item, boolean bn, boolean again) {
        // The Azan plays once. A repeat uses the ordinary reminder sound.
        String channelKind = again ? "reminder" : item.kind;
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled() || !channelEnabled(context, channelKind)) return;
        boolean azan = "azan".equals(item.kind);
        String time = AzanSchedule.clock12(item.timeString);
        boolean call = azan && !again;
        String title = item.label + (bn ? (call ? " আজান" : " রিমাইন্ডার") : (call ? " Azan" : " reminder"));
        String text = azan ? (bn ? "নামাজের সময় হয়েছে।" : "It is time to pray.")
                : (bn ? "নামাজ শুরু " : "Prayer starts at ") + time;
        // Android owns the sound and honours the channel, volume, quiet hours and DND.
        NotificationCompat.Builder note = new NotificationCompat.Builder(context, channel(channelKind))
                .setSmallIcon(R.drawable.ic_stat_selfsync).setContentIntent(openApp(context)).setAutoCancel(true)
                .setColor(0xff28735b).setWhen(again ? System.currentTimeMillis() : item.time).setShowWhen(true).setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setCategory(call ? NotificationCompat.CATEGORY_ALARM : NotificationCompat.CATEGORY_REMINDER)
                .setSubText(bn ? "নামাজ" : "Prayer schedule").setContentTitle(title).setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text));
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) note.setSound(sound(context, channelKind));
        if (azan) note.addAction(0, bn ? "সময়মতো পড়েছি" : "Prayed on time", answer(context, item, bn, PRAYED))
                .addAction(0, bn ? "১০ মিনিট পরে" : "In 10 minutes", answer(context, item, bn, SNOOZE));
        NotificationManagerCompat.from(context).notify(item.id, 1, note.build());
    }
}
