package com.selfsync.app;

import android.annotation.SuppressLint;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * Plays the Azan. A notification channel's own sound is cut off by Android as soon as the phone is
 * unlocked or the shade is opened, and cannot be paused, so the sound belongs to this service.
 */
// Callers check the permission first, and Android drops a notification posted after it was revoked.
@SuppressLint("MissingPermission")
public final class AzanPlayerService extends Service {
    private static final String TAG = "AzanPlayer";
    private static final String PLAY = "com.selfsync.app.AZAN_PLAY";
    private static final String PAUSE = "com.selfsync.app.AZAN_PAUSE";
    private static final String STOP = "com.selfsync.app.AZAN_STOP";
    private static final String SWIPED = "com.selfsync.app.AZAN_SWIPED";
    private static final int PREVIEW_NOTE = 0x60000000;
    private static final long PAUSE_LIMIT = 600_000L;
    private static final AudioAttributes SOUND = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
    // Read and written on the main thread only.
    private static AzanPlayerService running;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable pauseExpired = () -> finish(true);
    private final AudioManager.OnAudioFocusChangeListener focusListener = this::focusChanged;
    private AudioFocusRequest focusRequest;
    private MediaPlayer player;
    private MediaSession session;
    private AzanSchedule.Event event;
    private boolean bn, preview, resumeOnFocus;

    /** Called when a prayer's Azan is due. */
    static void announce(Context context, AzanSchedule.Event event, boolean bn) {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        NotificationManager notifications = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        int filter = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? notifications.getCurrentInterruptionFilter()
                : NotificationManager.INTERRUPTION_FILTER_ALL;
        if (AzanSound.mayStartAloud(audio.getRingerMode(), filter, AzanReceiver.azanImportance(context), audio.getMode())) {
            try {
                // The alarm's wake lock ends with its broadcast. Keep the CPU on until the player holds its own.
                PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
                power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "selfsync:azan-start").acquire(15_000L);
                start(context, event, bn, false);
                return;
            } catch (RuntimeException refused) {
                Log.w(TAG, "Android did not allow Azan playback to start", refused);
            }
        }
        NotificationManagerCompat.from(context).notify(noteId(event), notice(context, event, bn, false, State.IDLE).build());
    }

    static void start(Context context, AzanSchedule.Event event, boolean bn, boolean preview) {
        ContextCompat.startForegroundService(context, command(context, PLAY, event, bn, preview));
    }

    /** Removes this prayer's Azan notification, ending playback if it is the one being played. */
    static void dismiss(Context context, AzanSchedule.Event event) {
        new Handler(Looper.getMainLooper()).post(() -> {
            if (running != null && running.event != null && !running.preview && running.event.id.equals(event.id)) running.finish(false);
            NotificationManagerCompat.from(context).cancel(noteId(event));
        });
    }

    private static int noteId(AzanSchedule.Event event) { return 0x50000000 | (event.id.hashCode() & 0x0fffffff); }

    private static Intent command(Context context, String action, AzanSchedule.Event event, boolean bn, boolean preview) {
        Intent intent = AzanReceiver.pack(new Intent(context, AzanPlayerService.class).setAction(action), event, bn).putExtra("azan_preview", preview);
        // Extras do not distinguish pending intents, so a test needs its own address.
        return preview ? intent.setData(Uri.fromParts("selfsync-prayer-test", event.id, null)) : intent;
    }

    private static PendingIntent control(Context context, String action, AzanSchedule.Event event, boolean bn, boolean preview) {
        Intent intent = command(context, action, event, bn, preview);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        // Only Play may have to start the service; it always enters the foreground.
        return PLAY.equals(action) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? PendingIntent.getForegroundService(context, 0, intent, flags) : PendingIntent.getService(context, 0, intent, flags);
    }

    private enum State { PLAYING, PAUSED, IDLE }

    private static NotificationCompat.Builder notice(Context context, AzanSchedule.Event event, boolean bn, boolean preview, State state) {
        String title = preview ? (bn ? "আজান পরীক্ষা" : "Azan test") : event.label + (bn ? " আজান" : " Azan");
        String text = state == State.PLAYING ? (bn ? "আজান চলছে" : "Azan is playing")
                : state == State.PAUSED ? (bn ? "আজান থামানো আছে" : "Azan is paused")
                : preview ? (bn ? "পরীক্ষা শেষ হয়েছে।" : "The test has ended.") : (bn ? "নামাজের সময় হয়েছে।" : "It is time to pray.");
        NotificationCompat.Builder note = new NotificationCompat.Builder(context, AzanReceiver.AZAN_CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_selfsync).setContentIntent(AzanReceiver.openApp(context))
                .setColor(0xff28735b).setWhen(event.time).setShowWhen(!preview).setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH).setCategory(NotificationCompat.CATEGORY_ALARM)
                // The controls must be usable from the lock screen. Only the prayer's name is shown.
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .setSubText(bn ? "নামাজ" : "Prayer schedule").setContentTitle(title).setContentText(text)
                .setOngoing(state == State.PLAYING).setAutoCancel(state == State.IDLE);
        if (state == State.PLAYING) note.addAction(0, bn ? "থামান" : "Pause", control(context, PAUSE, event, bn, preview));
        else note.addAction(0, state == State.PAUSED ? (bn ? "চালান" : "Play") : (bn ? "আজান শুনুন" : "Play Azan"), control(context, PLAY, event, bn, preview));
        if (state != State.IDLE) {
            note.addAction(0, bn ? "বন্ধ করুন" : "Stop", control(context, STOP, event, bn, preview))
                    .setDeleteIntent(control(context, SWIPED, event, bn, preview));
        }
        if (!preview) {
            note.addAction(0, bn ? "সময়মতো পড়েছি" : "Prayed on time", AzanReceiver.answer(context, event, bn, AzanReceiver.PRAYED));
            if (state == State.IDLE) note.addAction(0, bn ? "১০ মিনিট পরে" : "In 10 minutes", AzanReceiver.answer(context, event, bn, AzanReceiver.SNOOZE));
        }
        return note;
    }

    private int noteId() { return preview ? PREVIEW_NOTE : noteId(event); }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        running = this;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (PLAY.equals(action)) play(intent);
        else if (player == null) stopSelf();
        else if (event.id.equals(intent == null ? null : intent.getStringExtra("azan_id"))) {
            if (PAUSE.equals(action)) pause(false);
            else if (STOP.equals(action)) finish(true);
            else if (SWIPED.equals(action)) finish(false);
        }
        return START_NOT_STICKY;
    }

    private void play(Intent intent) {
        AzanSchedule.Event next = AzanReceiver.unpack(intent);
        boolean nextPreview = intent.getBooleanExtra("azan_preview", false);
        // A test never replaces a real Azan that is already on.
        if (player != null && nextPreview && !preview) {
            enterForeground(player.isPlaying() ? State.PLAYING : State.PAUSED);
            return;
        }
        boolean same = player != null && event.id.equals(next.id) && preview == nextPreview;
        if (!same) {
            releasePlayer();
            event = next;
            preview = nextPreview;
        }
        bn = intent.getBooleanExtra("azan_bn", false);
        AzanReceiver.channelEnabled(this, "azan");
        try {
            // Android requires this promptly after every startForegroundService call.
            enterForeground(State.PLAYING);
            if (!same) prepare();
            resume();
        } catch (RuntimeException error) {
            Log.w(TAG, "Azan could not be played", error);
            finish(true);
        }
    }

    private void enterForeground(State state) {
        ServiceCompat.startForeground(this, noteId(), notice(this, event, bn, preview, state).build(),
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0);
    }

    private void prepare() {
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        player = MediaPlayer.create(this, R.raw.azan1, SOUND, audio.generateAudioSessionId());
        if (player == null) throw new IllegalStateException("Azan audio unavailable");
        player.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
        player.setOnCompletionListener(done -> finish(true));
        player.setOnErrorListener((failed, what, extra) -> { finish(true); return true; });
        // Headset buttons control playback, and the volume keys change this sound even on the lock screen.
        session = new MediaSession(this, "SelfSync Azan");
        session.setPlaybackToLocal(SOUND);
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, event.label).build());
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { resume(); }
            @Override public void onPause() { pause(false); }
            @Override public void onStop() { finish(true); }
        }, main);
        session.setActive(true);
    }

    private void resume() {
        if (player == null) return;
        if (!requestFocus()) { pause(false); return; }
        resumeOnFocus = false;
        main.removeCallbacks(pauseExpired);
        player.start();
        show(State.PLAYING);
    }

    private void pause(boolean untilFocusReturns) {
        if (player == null) return;
        resumeOnFocus = untilFocusReturns;
        if (player.isPlaying()) player.pause();
        if (!untilFocusReturns) abandonFocus();
        main.removeCallbacks(pauseExpired);
        main.postDelayed(pauseExpired, PAUSE_LIMIT);
        show(State.PAUSED);
    }

    private void show(State state) {
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP)
                .setState(state == State.PLAYING ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        player.getCurrentPosition(), state == State.PLAYING ? 1f : 0f).build());
        NotificationManagerCompat.from(this).notify(noteId(), notice(this, event, bn, preview, state).build());
    }

    /** Ends playback. A prayer's notification stays, so it can still be answered. */
    private void finish(boolean keepNotice) {
        if (event == null) { stopSelf(); return; }
        releasePlayer();
        boolean keep = keepNotice && !preview;
        ServiceCompat.stopForeground(this, keep ? ServiceCompat.STOP_FOREGROUND_DETACH : ServiceCompat.STOP_FOREGROUND_REMOVE);
        if (keep) NotificationManagerCompat.from(this).notify(noteId(), notice(this, event, bn, false, State.IDLE).build());
        stopSelf();
    }

    private void releasePlayer() {
        main.removeCallbacks(pauseExpired);
        resumeOnFocus = false;
        abandonFocus();
        if (session != null) { session.release(); session = null; }
        if (player != null) { player.release(); player = null; }
    }

    private void focusChanged(int change) {
        if (player == null) return;
        if (change == AudioManager.AUDIOFOCUS_GAIN) { if (resumeOnFocus) resume(); }
        else if (change == AudioManager.AUDIOFOCUS_LOSS) pause(false);
        else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT && player.isPlaying()) pause(true);
    }

    @SuppressWarnings("deprecation")
    private boolean requestFocus() {
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        int result;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (focusRequest == null) focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(SOUND).setOnAudioFocusChangeListener(focusListener, main).build();
            result = audio.requestAudioFocus(focusRequest);
        } else result = audio.requestAudioFocus(focusListener, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
        return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    @SuppressWarnings("deprecation")
    private void abandonFocus() {
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) audio.abandonAudioFocus(focusListener);
        else if (focusRequest != null) { audio.abandonAudioFocusRequest(focusRequest); focusRequest = null; }
    }

    @Override public void onDestroy() {
        releasePlayer();
        if (running == this) running = null;
        super.onDestroy();
    }
}
