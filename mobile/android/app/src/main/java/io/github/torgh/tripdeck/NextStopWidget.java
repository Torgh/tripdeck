package io.github.torgh.tripdeck;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The next stop on the home screen: what, when, and a button to Google Maps. The app writes the stops to
 * come (lib/widget.ts); this only picks the first one not over yet, and wakes when it is.
 */
public class NextStopWidget extends AppWidgetProvider {
    static final String PREFS = "widget";
    static final String STOPS = "stops";
    static final String NAVIGATE = "navigate";
    static final String EMPTY = "empty";
    /** Opens the app on a day; WidgetPlugin reads it. */
    static final String ACTION_OPEN_DAY = "io.github.torgh.tripdeck.OPEN_DAY";
    static final String EXTRA_TRIP = "tripId";
    static final String EXTRA_DAY = "day";

    /** Draws every widget again, after the app changed the stops. */
    static void refresh(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, NextStopWidget.class));
        if (ids.length > 0) draw(context, manager, ids);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        draw(context, manager, ids);
    }

    @Override
    public void onDisabled(Context context) {
        context.getSystemService(AlarmManager.class).cancel(wakeUp(context));
    }

    private static void draw(Context context, AppWidgetManager manager, int[] ids) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONObject stop = nextStop(prefs.getString(STOPS, "[]"));
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_next_stop);

        Intent open = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        String navigate = "";
        if (stop == null) {
            views.setTextViewText(R.id.widget_when, context.getString(R.string.app_name));
            views.setTextViewText(R.id.widget_title, prefs.getString(EMPTY, context.getString(R.string.widget_empty)));
            views.setViewVisibility(R.id.widget_detail, View.GONE);
        } else {
            views.setTextViewText(R.id.widget_when, stop.optString("when"));
            views.setTextViewText(R.id.widget_title, stop.optString("title"));
            views.setTextViewText(R.id.widget_detail, stop.optString("detail"));
            views.setViewVisibility(R.id.widget_detail, stop.optString("detail").isEmpty() ? View.GONE : View.VISIBLE);
            navigate = stop.optString("navigate");
            open.setAction(ACTION_OPEN_DAY).putExtra(EXTRA_TRIP, stop.optString("tripId")).putExtra(EXTRA_DAY, stop.optInt("day"));
            // At the stop's end the next one takes its place. Inexact: a few minutes late does no harm,
            // and an exact alarm would need a permission.
            context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC, stop.optLong("until"), wakeUp(context));
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        views.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(context, 0, open, flags));
        views.setViewVisibility(R.id.widget_navigate, navigate.isEmpty() ? View.GONE : View.VISIBLE);
        if (!navigate.isEmpty()) {
            views.setTextViewText(R.id.widget_navigate, prefs.getString(NAVIGATE, context.getString(R.string.widget_navigate)));
            Intent maps = new Intent(Intent.ACTION_VIEW, Uri.parse(navigate));
            views.setOnClickPendingIntent(R.id.widget_navigate, PendingIntent.getActivity(context, 1, maps, flags));
        }
        manager.updateAppWidget(ids, views);
    }

    private static JSONObject nextStop(String json) {
        try {
            JSONArray stops = new JSONArray(json);
            long now = System.currentTimeMillis();
            for (int i = 0; i < stops.length(); i++) {
                if (stops.getJSONObject(i).getLong("until") > now) return stops.getJSONObject(i);
            }
        } catch (JSONException e) {
            Log.w("NextStopWidget", "Could not read the stops", e);
        }
        return null;
    }

    private static PendingIntent wakeUp(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName widget = new ComponentName(context, NextStopWidget.class);
        Intent update = new Intent(context, NextStopWidget.class)
            .setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, manager.getAppWidgetIds(widget));
        return PendingIntent.getBroadcast(context, 2, update, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
