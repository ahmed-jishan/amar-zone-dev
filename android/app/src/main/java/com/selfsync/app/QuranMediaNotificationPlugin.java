package com.selfsync.app;

import android.app.NotificationChannel;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.BroadcastReceiver;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.PluginMethod;

@CapacitorPlugin(name = "QuranMediaNotification")
public class QuranMediaNotificationPlugin extends Plugin {
    private static final int NOTIFICATION_ID = 4242;
    private static final String CHANNEL_ID = "selfsync_quran_media";
    private MediaSession session;
    private BroadcastReceiver receiver;
    private String activeId;

    private synchronized void dispatch(String id, String action, boolean desiredPlayback) {
        if (id == null || !id.equals(activeId) || session == null || !hasListeners("quranMediaAction")) return;
        if (!"playPause".equals(action) && !"stop".equals(action) && !"next".equals(action) && !"previous".equals(action)) return;
        JSObject event = new JSObject();
        event.put("playbackId", id);
        event.put("action", action);
        if ("playPause".equals(action)) event.put("playing", desiredPlayback);
        notifyListeners("quranMediaAction", event);
    }

    private PendingIntent control(Context context, String id, String action, boolean play) {
        Intent intent = new Intent(context.getPackageName() + ".QURAN_CONTROL").setPackage(context.getPackageName());
        intent.putExtra("id", id).putExtra("action", action).putExtra("play", play);
        int flags = PendingIntent.FLAG_CANCEL_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, (id + ":" + action + play).hashCode(), intent, flags);
    }

    private void prepare(Context context, final String id) {
        if (receiver == null) {
            receiver = new BroadcastReceiver() {
                @Override public void onReceive(Context c, Intent intent) {
                    dispatch(intent.getStringExtra("id"), intent.getStringExtra("action"), intent.getBooleanExtra("play", false));
                }
            };
            ContextCompat.registerReceiver(context, receiver, new IntentFilter(context.getPackageName() + ".QURAN_CONTROL"), ContextCompat.RECEIVER_NOT_EXPORTED);
        }
        if (id.equals(activeId) && session != null) return;
        if (session != null) session.release();
        activeId = id;
        session = new MediaSession(context, "SelfSync Quran");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { dispatch(id, "playPause", true); }
            @Override public void onPause() { dispatch(id, "playPause", false); }
            @Override public void onStop() { dispatch(id, "stop", false); }
            @Override public void onSkipToNext() { dispatch(id, "next", false); }
            @Override public void onSkipToPrevious() { dispatch(id, "previous", false); }
        }, new Handler(Looper.getMainLooper()));
        session.setActive(true);
    }

    @PluginMethod
    public synchronized void update(PluginCall call) {
        try {
            Context context = getContext();
            NotificationManager notifications = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (notifications == null) { call.reject("Notifications unavailable"); return; }
            String id = call.getString("playbackId", "");
            if (id.isEmpty() || id.length() > 128) { call.reject("No active track"); return; }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Quran playback", NotificationManager.IMPORTANCE_LOW);
                channel.setDescription("Controls for Quran audio playback");
                notifications.createNotificationChannel(channel);
            }

            String title = call.getString("title", "Quran");
            String subtitle = call.getString("subtitle", "");
            String ayahLine = call.getString("ayahLine", "");
            boolean playing = call.getBoolean("playing", false);
            prepare(context, id);
            session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle).build());
            session.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE |
                PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, playing ? 1f : 0f).build());

            Intent openApp = new Intent(context, MainActivity.class);
            openApp.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent openPending = PendingIntent.getActivity(context, 4243, openApp, flags);

            Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(context, CHANNEL_ID) : new Notification.Builder(context);
            builder.setSmallIcon(R.drawable.ic_stat_selfsync)
                .setContentTitle(title)
                .setContentText(subtitle)
                .setSubText(ayahLine)
                .setOngoing(playing)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .addAction(android.R.drawable.ic_media_previous, "Previous", control(context, id, "previous", false))
                .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, playing ? "Pause" : "Play", control(context, id, "playPause", !playing))
                .addAction(android.R.drawable.ic_media_next, "Next", control(context, id, "next", false))
                .addAction(android.R.drawable.ic_delete, "Stop", control(context, id, "stop", false))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
                .setContentIntent(openPending);

            notifications.notify(NOTIFICATION_ID, builder.build());
            call.resolve();
        } catch (Exception error) {
            clear();
            call.reject("Could not update Quran notification", error);
        }
    }

    @PluginMethod
    public void hide(PluginCall call) {
        clear();
        call.resolve();
    }

    private synchronized void clear() {
        activeId = null;
        if (session != null) { session.release(); session = null; }
        if (receiver != null) {
            try { getContext().unregisterReceiver(receiver); } catch (IllegalArgumentException ignored) { }
            receiver = null;
        }
        NotificationManager notifications = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (notifications != null) notifications.cancel(NOTIFICATION_ID);
    }

    @Override protected void handleOnDestroy() { clear(); super.handleOnDestroy(); }
}
