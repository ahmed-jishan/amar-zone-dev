package com.selfsync.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.widget.RemoteViews;

public final class QuickActionsWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.capture_widget);
        views.setOnClickPendingIntent(R.id.capture_add_task, open(context, CaptureRequest.TASK));
        views.setOnClickPendingIntent(R.id.capture_add_expense, open(context, CaptureRequest.EXPENSE));
        manager.updateAppWidget(ids, views);
    }

    static PendingIntent open(Context context, String action) {
        Intent intent = new Intent(context, CaptureActivity.Widget.class).setAction(action);
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
        return PendingIntent.getActivity(context, 0, intent, flags);
    }
}
