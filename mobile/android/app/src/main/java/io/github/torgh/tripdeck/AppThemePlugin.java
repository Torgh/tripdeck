package io.github.torgh.tripdeck;

import android.content.Context;
import androidx.appcompat.app.AppCompatDelegate;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The app's own light / dark choice for the parts of the screen Android draws. */
@CapacitorPlugin(name = "AppTheme")
public class AppThemePlugin extends Plugin {
    private static final String PREFS = "theme";

    /** Before the activity gets its resources, so the first frame already has the chosen theme. */
    static void applySaved(Context context) {
        apply(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(PREFS, "system"));
    }

    @PluginMethod
    public void set(PluginCall call) {
        String theme = call.getString("theme", "system");
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(PREFS, theme).apply();
        getActivity().runOnUiThread(() -> {
            apply(theme);
            call.resolve();
        });
    }

    private static void apply(String theme) {
        AppCompatDelegate.setDefaultNightMode(
            "dark".equals(theme)
                ? AppCompatDelegate.MODE_NIGHT_YES
                : "light".equals(theme) ? AppCompatDelegate.MODE_NIGHT_NO : AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
        );
    }
}
