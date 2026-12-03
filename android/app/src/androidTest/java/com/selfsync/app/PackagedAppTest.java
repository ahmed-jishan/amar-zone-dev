package com.selfsync.app;

import static org.junit.Assert.*;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.InputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class PackagedAppTest {
    @Test public void includesInterfaceAndLocalAlarmSound() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("com.selfsync.app", c.getPackageName());
        assertNotNull(c.getPackageManager().getLaunchIntentForPackage(c.getPackageName()));
        try (InputStream index = c.getAssets().open("public/index.html")) { assertTrue(index.read() != -1); }
        try (InputStream market = c.getAssets().open("public/market/index.html")) { assertTrue(market.read() != -1); }
        try (InputStream prices = c.getAssets().open("public/market-prices.json")) { assertTrue(prices.read() != -1); }
        assertNotEquals(0, c.getResources().getIdentifier("azan1", "raw", c.getPackageName()));
    }

    @Test public void launchesBundledShellOrExistingPinGate() throws Exception {
        Instrumentation inst = InstrumentationRegistry.getInstrumentation();
        Context c = inst.getTargetContext();
        MainActivity activity = (MainActivity) inst.startActivitySync(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        try {
            long deadline = SystemClock.elapsedRealtime() + 30000;
            AtomicBoolean ready = new AtomicBoolean();
            while (!ready.get() && SystemClock.elapsedRealtime() < deadline) {
                CountDownLatch response = new CountDownLatch(1);
                inst.runOnMainSync(() -> activity.getBridge().getWebView().evaluateJavascript(
                    "Boolean(window.Capacitor && Capacitor.getPlatform()==='android' && document.querySelector('nav.shell-nav,#app-lock-title'))",
                    value -> { ready.set("true".equals(value)); response.countDown(); }));
                response.await(1, TimeUnit.SECONDS);
                if (!ready.get()) SystemClock.sleep(100);
            }
            assertTrue("Bundled app did not reach navigation or PIN gate", ready.get());
        } finally { inst.runOnMainSync(activity::finish); }
    }
}
