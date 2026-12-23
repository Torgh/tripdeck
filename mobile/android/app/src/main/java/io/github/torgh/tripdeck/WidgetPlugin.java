package io.github.torgh.tripdeck;

import android.content.Context;
import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Gives the home screen widget its stops, and the app the day tapped on it. */
@CapacitorPlugin(name = "Widget")
public class WidgetPlugin extends Plugin {
    private JSObject tapped;

    @Override
    public void load() {
        keep(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (keep(intent)) notifyListeners("open", new JSObject());
    }

    private synchronized boolean keep(Intent intent) {
        if (intent == null || !NextStopWidget.ACTION_OPEN_DAY.equals(intent.getAction())) return false;
        // From the recent apps it is only the app being opened again.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        tapped = new JSObject();
        tapped.put("tripId", intent.getStringExtra(NextStopWidget.EXTRA_TRIP));
        tapped.put("day", intent.getIntExtra(NextStopWidget.EXTRA_DAY, 0));
        intent.setAction(Intent.ACTION_MAIN);
        return true;
    }

    /** `stops`: JSON of lib/widget.ts; `navigate` and `empty`: the words, in the app's language. */
    @PluginMethod
    public void set(PluginCall call) {
        getContext()
            .getSharedPreferences(NextStopWidget.PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(NextStopWidget.STOPS, call.getString("stops", "[]"))
            .putString(NextStopWidget.NAVIGATE, call.getString("navigate"))
            .putString(NextStopWidget.EMPTY, call.getString("empty"))
            .apply();
        NextStopWidget.refresh(getContext());
        call.resolve();
    }

    /** The day tapped on the widget, once. */
    @PluginMethod
    public synchronized void takeTapped(PluginCall call) {
        call.resolve(tapped == null ? new JSObject() : tapped);
        tapped = null;
    }
}
