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
import org.json.JSONObject;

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
        if (intent == null) return;
        try {
            String id = intent.getStringExtra("azan_id");
            JSONObject item = AzanNativePlugin.consume(context, id, intent.getLongExtra("azan_time", 0));
            if (item == null || !NotificationManagerCompat.from(context).areNotificationsEnabled()) return;
            String kind = item.getString("kind");
            if (!channelEnabled(context, kind)) return;
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent open = PendingIntent.getActivity(context, 1001, new Intent(context, MainActivity.class)
                    .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
            // The OS channel owns the sound. No parallel MediaPlayer that ignores mute or DND.
            NotificationCompat.Builder note = new NotificationCompat.Builder(context, channel(kind))
                    .setSmallIcon(context.getApplicationInfo().icon).setContentIntent(open).setAutoCancel(true)
                    .setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                    .setSound(sound(context, kind)).setContentTitle(item.getString("label"))
                    .setContentText("azan".equals(kind) ? "Azan time" : "Prayer starts at " + item.getString("timeString"));
            NotificationManagerCompat.from(context).notify(id, 1, note.build());
        } catch (Exception error) { Log.w("PrayerAlarms", "Prayer notification was not delivered", error); }
    }
}
