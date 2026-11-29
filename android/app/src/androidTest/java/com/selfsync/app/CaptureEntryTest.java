package com.selfsync.app;

import static org.junit.Assert.*;

import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StyleSpan;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.CapConfig;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class CaptureEntryTest {
    private Intent share(String text) {
        return new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
    }

    @Test public void decodeOnlyPlainTextAndPrivateWidgetActions() {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            CaptureRequest.take(0);
            assertFalse(CaptureRequest.offer(share("fixture").setType("text/html"), false, 0));
            assertFalse(CaptureRequest.offer(share("fixture").setAction(Intent.ACTION_SEND_MULTIPLE), false, 0));
            assertFalse(CaptureRequest.offer(share("fixture").setAction(Intent.ACTION_VIEW), false, 0));
            assertFalse(CaptureRequest.offer(share("fixture").addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY), false, 0));
            assertFalse(CaptureRequest.offer(share("fixture").putExtra(Intent.EXTRA_STREAM, Uri.parse("content://example.invalid/item")), false, 0));
            assertFalse(CaptureRequest.offer(share("fixture").setDataAndType(Uri.parse("https://example.invalid"), "text/plain"), false, 0));
            assertFalse(CaptureRequest.offer(share("fixture").putExtra(Intent.EXTRA_TEXT, 123), false, 0));
            assertFalse(CaptureRequest.offer(share("  "), false, 0));
            assertFalse(CaptureRequest.offer(new Intent(CaptureRequest.TASK).putExtra("source", "widget"), false, 0));
            assertFalse(CaptureRequest.offer(share("fixture"), true, 0));
            assertFalse(CaptureRequest.offer(new Intent(CaptureRequest.WAKE), true, 0));
            assertNull(CaptureRequest.take(0));
            for (String action : new String[] {CaptureRequest.TASK, CaptureRequest.EXPENSE}) {
                assertTrue(CaptureRequest.offer(new Intent(action).putExtra("url", "https://example.invalid"), true, 0));
                CaptureRequest widget = CaptureRequest.take(1);
                assertEquals(action, widget.action);
                assertNull(widget.text);
            }
        });
    }

    @Test public void oneClipOnlyWithoutUrisNestedIntentsOrSpans() {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            Intent input = new Intent(Intent.ACTION_SEND).setType("text/plain");
            ClipData clip = ClipData.newPlainText(null, "fixture");
            input.setClipData(clip);
            assertTrue(CaptureRequest.offer(input, false, 0));
            assertEquals("fixture", CaptureRequest.take(1).text);
            clip.addItem(new ClipData.Item("second"));
            assertFalse(CaptureRequest.offer(input, false, 0));
            input.setClipData(new ClipData(null, new String[] {"text/html"}, new ClipData.Item("fixture")));
            assertFalse(CaptureRequest.offer(input, false, 0));
            input.setClipData(ClipData.newIntent(null, new Intent(Intent.ACTION_VIEW)));
            assertFalse(CaptureRequest.offer(input, false, 0));
            input.setClipData(ClipData.newRawUri(null, Uri.parse("content://example.invalid/item")));
            assertFalse(CaptureRequest.offer(input, false, 0));
            SpannableString styled = new SpannableString("styled fixture");
            styled.setSpan(new StyleSpan(android.graphics.Typeface.BOLD), 0, 6, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            assertTrue(CaptureRequest.offer(share("").putExtra(Intent.EXTRA_TEXT, (CharSequence) styled), false, 0));
            assertEquals("styled fixture", CaptureRequest.take(1).text);
        });
    }

    @Test public void boundedLatestSlotIsConsumedOnceAndExpiresDuringSleep() {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            StringBuilder large = new StringBuilder();
            for (int i = 0; i < CaptureRequest.MAX_TEXT - 1; i++) large.append('x');
            large.append("\ud83d\ude00trailing text");
            for (int i = 0; i < 100; i++) assertTrue(CaptureRequest.offer(share("earlier"), false, 10));
            assertTrue(CaptureRequest.offer(share(large.toString()), false, 10));
            CaptureRequest last = CaptureRequest.take(11);
            assertTrue(last.truncated);
            assertEquals(CaptureRequest.MAX_TEXT - 1, last.text.length());
            assertNull(CaptureRequest.take(11));
            assertTrue(CaptureRequest.offer(share("expired"), false, 10));
            assertNull(CaptureRequest.take(10 + CaptureRequest.LIFETIME_MS));
            assertFalse(CaptureRequest.hasPending());
        });
    }

    @Test public void manifestExposesOnlyTextShareAndMainReceivesNoSenderData() throws Exception {
        Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
        PackageManager pm = app.getPackageManager();
        ComponentName share = new ComponentName(app, CaptureActivity.class);
        assertTrue(pm.getActivityInfo(share, 0).exported);
        assertFalse(pm.getActivityInfo(new ComponentName(app, CaptureActivity.Widget.class), 0).exported);
        assertFalse(pm.getReceiverInfo(new ComponentName(app, QuickActionsWidget.class), 0).exported);
        for (String type : new String[] {"text/plain", "text/html", "image/png"}) {
            boolean found = false;
            Intent send = new Intent(Intent.ACTION_SEND).setType(type).setPackage(app.getPackageName());
            for (ResolveInfo target : pm.queryIntentActivities(send, PackageManager.MATCH_DEFAULT_ONLY)) {
                if (share.getClassName().equals(target.activityInfo.name)) found = true;
            }
            assertEquals("text/plain".equals(type), found);
        }
        Intent wake = CaptureActivity.wakeIntent(app);
        assertEquals(new ComponentName(app, MainActivity.class), wake.getComponent());
        assertNull(wake.getData());
        assertNull(wake.getExtras());
        assertNull(wake.getClipData());
        assertNull(wake.getType());
        assertEquals(CaptureRequest.WAKE, wake.getAction());
    }

    @Test public void packagedBridgeIsPrivateAndWidgetActionsAreDistinct() {
        Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertFalse(CapConfig.loadDefault(app).isLoggingEnabled());
        PendingIntent task = QuickActionsWidget.open(app, CaptureRequest.TASK);
        PendingIntent expense = QuickActionsWidget.open(app, CaptureRequest.EXPENSE);
        assertEquals(app.getPackageName(), task.getCreatorPackage());
        assertEquals(app.getPackageName(), expense.getCreatorPackage());
        assertNotEquals(task, expense);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            assertTrue(task.isImmutable());
            assertTrue(expense.isImmutable());
        }
    }
}
