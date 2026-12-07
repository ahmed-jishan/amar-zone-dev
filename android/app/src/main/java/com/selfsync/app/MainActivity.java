package com.selfsync.app;

import android.os.Bundle;
import android.os.Build;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AzanNativePlugin.class);
        registerPlugin(NativeFileSavePlugin.class);
        registerPlugin(QuranMediaNotificationPlugin.class);
        registerPlugin(CaptureInboxPlugin.class);
        registerPlugin(GmailConsentPlugin.class);
        registerPlugin(PrayerAddressPlugin.class);
        registerPlugin(CommandVoicePlugin.class);
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
    }
}
