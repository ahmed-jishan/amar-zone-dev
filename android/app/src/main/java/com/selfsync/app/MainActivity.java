package com.selfsync.app;

import android.os.Bundle;
import androidx.core.splashscreen.SplashScreen;
import android.os.Build;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        try {
            SplashScreen.installSplashScreen(this);
        } catch (RuntimeException ignored) {
            // A failed launch decoration must not prevent the main activity from opening.
            setTheme(R.style.AppTheme_NoActionBar);
        }
        registerPlugin(AzanNativePlugin.class);
        registerPlugin(CompassPlugin.class);
        registerPlugin(NativeFileSavePlugin.class);
        registerPlugin(QuranMediaNotificationPlugin.class);
        registerPlugin(CaptureInboxPlugin.class);
        registerPlugin(GmailConsentPlugin.class);
        registerPlugin(PrayerAddressPlugin.class);
        registerPlugin(CommandVoicePlugin.class);
        super.onCreate(savedInstanceState);
        AppShortcuts.publish(this);
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
    }
}
