package com.selfsync.app;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * Keeps the app alive while the WebView recites, so playback goes on from ayah to ayah with the screen off.
 * It owns no audio. One notification stays in place for the whole recitation.
 */
public final class QuranPlaybackService extends Service {
    // Renewed at every ayah; the longest ayah is well under this.
    private static final long AWAKE = 1_800_000L;
    private static QuranPlaybackService running;
    private static Notification latest;
    private static int latestId;
    private static boolean awake, ended;
    private PowerManager.WakeLock wakeLock;

    static synchronized void show(Context context, int id, Notification notification, boolean playing) {
        latest = notification;
        ended = false;
        latestId = id;
        awake = playing;
        if (running != null) running.apply();
        else {
            try {
                ContextCompat.startForegroundService(context, new Intent(context, QuranPlaybackService.class));
                return;
            } catch (RuntimeException refused) {
                Log.w("QuranPlayback", "Android did not allow background recitation", refused);
            }
        }
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.notify(id, notification);
    }

    static synchronized void end(Context context) {
        ended = true;
        // A service that is still starting must reach the foreground before it may stop; see onStartCommand.
        if (running != null) running.finish();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        synchronized (QuranPlaybackService.class) {
            try {
                ServiceCompat.startForeground(this, latestId, latest,
                        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0);
            } catch (RuntimeException refused) {
                Log.w("QuranPlayback", "Android did not allow background recitation", refused);
                NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (manager != null && !ended) manager.notify(latestId, latest);
                stopSelf();
                return START_NOT_STICKY;
            }
            if (ended) finish();
            else {
                running = this;
                apply();
            }
        }
        return START_NOT_STICKY;
    }

    @SuppressLint("WakelockTimeout")
    private void apply() {
        if (wakeLock == null) {
            wakeLock = ((PowerManager) getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "selfsync:quran");
            wakeLock.setReferenceCounted(false);
        }
        if (awake) wakeLock.acquire(AWAKE);
        else if (wakeLock.isHeld()) wakeLock.release();
    }

    private void finish() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        running = null;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onDestroy() {
        synchronized (QuranPlaybackService.class) {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
            if (running == this) running = null;
        }
        super.onDestroy();
    }
}
