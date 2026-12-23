package io.github.torgh.tripdeck;

import android.content.Context;
import android.content.res.Configuration;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // AppCompat settles light or dark here, so the saved choice has to be known before.
    @Override
    protected void attachBaseContext(Context base) {
        AppThemePlugin.applySaved(base);
        super.attachBaseContext(base);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleAuthPlugin.class);
        registerPlugin(AppThemePlugin.class);
        registerPlugin(ShareTargetPlugin.class);
        registerPlugin(WidgetPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        matchSystemBars(getResources().getConfiguration());
    }

    // The activity is not recreated when the phone switches between light and dark, or the app's own
    // theme is changed (uiMode is in configChanges), so the clock and battery icons would keep the old
    // theme's colour.
    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        matchSystemBars(config);
    }

    /** Dark icons on the light theme, light icons on the dark one. */
    private void matchSystemBars(Configuration config) {
        boolean dark = (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
    }
}
