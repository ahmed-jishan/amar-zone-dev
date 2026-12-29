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
        if (intent == null || !AzanAlarms.DUE.equals(intent.getAction())) return;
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

    static PendingIntent openApp(Context context) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(context, 1001, new Intent(context, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
    }

    static void post(Context context, AzanSchedule.Event item, AzanSchedule.Coverage coverage) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled() || !channelEnabled(context, item.kind)) return;
        boolean azan = "azan".equals(item.kind);
        boolean bn = coverage != null && "bn".equals(coverage.language);
        int hour = Integer.parseInt(item.timeString.substring(0, 2));
        String time = (hour % 12 == 0 ? 12 : hour % 12) + item.timeString.substring(2) + (hour < 12 ? " AM" : " PM");
        String title = item.label + (bn ? (azan ? " আজান" : " রিমাইন্ডার") : (azan ? " Azan" : " reminder"));
        String text = azan ? (bn ? "নামাজের সময় হয়েছে।" : "It is time to pray.")
                : (bn ? "নামাজ শুরু " : "Prayer starts at ") + time;
        // Android owns the sound and honours the channel, volume, quiet hours and DND.
        NotificationCompat.Builder note = new NotificationCompat.Builder(context, channel(item.kind))
                .setSmallIcon(R.drawable.ic_stat_selfsync).setContentIntent(openApp(context)).setAutoCancel(true)
                .setColor(0xff28735b).setWhen(item.time).setShowWhen(true).setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setCategory(azan ? NotificationCompat.CATEGORY_ALARM : NotificationCompat.CATEGORY_REMINDER)
                .setSubText(bn ? "নামাজ" : "Prayer schedule").setContentTitle(title).setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text));
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) note.setSound(sound(context, item.kind));
        NotificationManagerCompat.from(context).notify(item.id, 1, note.build());
    }
}
