package com.selfsync.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;

/** Shows the next saved prayer alert. The saved plan holds only names and times, never a location. */
public final class PrayerWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        PendingResult pending = goAsync();
        AzanAlarms.RECEIVER.execute(() -> {
            try { refresh(context); }
            finally { pending.finish(); }
        });
    }

    /** Never let a home-screen decoration interfere with arming or delivering an alarm. */
    static void refresh(Context context) {
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            if (manager == null) return;
            int[] ids = manager.getAppWidgetIds(new ComponentName(context, PrayerWidget.class));
            if (ids == null || ids.length == 0) return;
            manager.updateAppWidget(ids, render(context, AzanAlarms.upcoming(context)));
        } catch (Exception error) {
            Log.w("PrayerWidget", "Prayer widget was not updated", error);
        }
    }

    static RemoteViews render(Context context, AzanSchedule.Event event) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.prayer_widget);
        views.setTextViewText(R.id.prayer_widget_name, event == null ? context.getString(R.string.prayer_widget_empty) : event.label);
        views.setViewVisibility(R.id.prayer_widget_time, event == null ? View.GONE : View.VISIBLE);
        if (event != null) views.setTextViewText(R.id.prayer_widget_time, AzanSchedule.clock12(event.timeString));
        Intent open = new Intent(context, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        views.setOnClickPendingIntent(R.id.prayer_widget_root, PendingIntent.getActivity(context, 1002, open, flags));
        return views;
    }
}
