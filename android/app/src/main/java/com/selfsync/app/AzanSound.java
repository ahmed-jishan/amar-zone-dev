package com.selfsync.app;

import android.app.NotificationManager;
import android.media.AudioManager;

final class AzanSound {
    private AzanSound() {}

    /** Respect silent mode, Do Not Disturb, a quieted channel and a call. Play stays available in the notification. */
    static boolean mayStartAloud(int ringerMode, int interruptionFilter, int importance, int audioMode) {
        return ringerMode == AudioManager.RINGER_MODE_NORMAL
                && (interruptionFilter == NotificationManager.INTERRUPTION_FILTER_ALL || interruptionFilter == NotificationManager.INTERRUPTION_FILTER_UNKNOWN)
                && importance >= NotificationManager.IMPORTANCE_DEFAULT && audioMode == AudioManager.MODE_NORMAL;
    }
}
