package com.selfsync.app;

import android.content.Context;
import android.content.Intent;
import android.util.Log;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import java.util.Arrays;

/** Long-press launcher entries. Registered at runtime so the preview package targets itself. */
final class AppShortcuts {
    private AppShortcuts() {}

    static void publish(Context context) {
        try {
            ShortcutManagerCompat.setDynamicShortcuts(context, Arrays.asList(
                    entry(context, "add-task", R.string.capture_add_task, CaptureRequest.TASK, 0),
                    entry(context, "add-expense", R.string.capture_add_expense, CaptureRequest.EXPENSE, 1)));
        } catch (RuntimeException unsupported) {
            Log.w("AppShortcuts", "Launcher shortcuts are unavailable", unsupported);
        }
    }

    private static ShortcutInfoCompat entry(Context context, String id, int label, String action, int rank) {
        // Same private entry as the widget: an action only, reviewed inside the unlocked app.
        Intent intent = new Intent(context, CaptureActivity.Widget.class).setAction(action);
        return new ShortcutInfoCompat.Builder(context, id).setShortLabel(context.getString(label)).setRank(rank)
                .setIcon(IconCompat.createWithResource(context, R.mipmap.ic_launcher)).setIntent(intent).build();
    }
}
