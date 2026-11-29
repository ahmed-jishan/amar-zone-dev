package com.selfsync.app;

import android.content.ClipData;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;

/** One process-local slot. Called on the main looper by the entry activities and plugin. */
final class CaptureRequest {
    static final int MAX_TEXT = 4096;
    static final int LIFETIME_MS = 5 * 60 * 1000;
    static final String WAKE = "com.selfsync.app.capture.OPEN";
    static final String TASK = "com.selfsync.app.capture.ADD_TASK";
    static final String EXPENSE = "com.selfsync.app.capture.ADD_EXPENSE";
    private static final Handler handler = new Handler(Looper.getMainLooper());
    private static CaptureRequest pending;
    private static final Runnable expire = () -> pending = null;
    private static int sequence;

    final int id;
    final String action;
    final String text;
    final boolean truncated;
    final long expiresAt;

    private CaptureRequest(String action, String text, boolean truncated, long now) {
        this.id = ++sequence;
        this.action = action;
        this.text = text;
        this.truncated = truncated;
        this.expiresAt = now + LIFETIME_MS;
    }

    static boolean offer(Intent intent, boolean privateWidgetEntry, long now) {
        if (intent == null || intent.getData() != null || intent.getSelector() != null ||
                (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        CaptureRequest next;
        try {
            String action = intent.getAction();
            if (privateWidgetEntry) {
                if ((!TASK.equals(action) && !EXPENSE.equals(action)) || intent.getType() != null || intent.getClipData() != null) return false;
                next = new CaptureRequest(action, null, false, now);
            } else {
                if (!Intent.ACTION_SEND.equals(action) || !"text/plain".equals(intent.getType()) || intent.hasExtra(Intent.EXTRA_STREAM)) return false;
                ClipData clip = intent.getClipData();
                if (clip != null && (clip.getItemCount() != 1 || !clip.getDescription().hasMimeType("text/plain") ||
                        clip.getItemAt(0).getUri() != null || clip.getItemAt(0).getIntent() != null)) return false;
                Bundle extras = intent.getExtras();
                Object value = extras == null ? null : extras.get(Intent.EXTRA_TEXT);
                if (value == null && clip != null) value = clip.getItemAt(0).getText();
                if (!(value instanceof CharSequence)) return false;
                CharSequence chars = (CharSequence) value;
                int length = chars.length();
                int end = Math.min(length, MAX_TEXT);
                if (end < length && end > 0 && Character.isHighSurrogate(chars.charAt(end - 1))) end--;
                // Copy only characters, never spans, HTML, a URI, the clip or its sender.
                char[] prefix = new char[end];
                TextUtils.getChars(chars, 0, end, prefix, 0);
                String text = new String(prefix);
                if (text.trim().isEmpty()) return false;
                next = new CaptureRequest(action, text, end < length, now);
            }
        } catch (RuntimeException malformedParcel) {
            return false;
        }
        handler.removeCallbacks(expire);
        pending = next;
        handler.postDelayed(expire, LIFETIME_MS);
        return true;
    }

    static boolean hasPending() {
        return pending != null;
    }

    static CaptureRequest take(long now) {
        CaptureRequest result = pending;
        pending = null;
        handler.removeCallbacks(expire);
        // elapsedRealtime includes device sleep; a delayed handler alone would not.
        return result != null && now < result.expiresAt ? result : null;
    }
}
