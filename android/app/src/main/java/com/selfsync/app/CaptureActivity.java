package com.selfsync.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;

public class CaptureActivity extends Activity {
    // This is a distinct, non-exported activity. No sender-controlled extra selects its decoder.
    public static final class Widget extends CaptureActivity {}

    static Intent wakeIntent(Context context) {
        return new Intent(context, MainActivity.class).setAction(CaptureRequest.WAKE)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Intent incoming = getIntent();
        setIntent(new Intent());
        try {
            if (state == null && CaptureRequest.offer(incoming, this instanceof Widget, SystemClock.elapsedRealtime())) {
                startActivity(wakeIntent(this));
            }
        } finally {
            finish();
        }
    }
}
