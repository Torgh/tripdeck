import { Capacitor, registerPlugin } from "@capacitor/core";
import type { ThemeChoice } from "@/lib/theme";
import { readThemeChoice, setThemeChoice } from "@/lib/useTheme";

/** AppThemePlugin.java: the status bar's icons and Android's own pickers follow the app's theme. */
const AppTheme = registerPlugin<{ set(options: { theme: ThemeChoice }): Promise<void> }>("AppTheme");

function tellAndroid(theme: ThemeChoice) {
  if (Capacitor.isNativePlatform()) AppTheme.set({ theme }).catch((err) => console.warn("Could not set the theme:", err));
}

export function chooseTheme(choice: ThemeChoice) {
  setThemeChoice(choice);
  tellAndroid(choice);
}

/** At the start, in case Android and the app remember different choices. */
export const applySavedTheme = () => tellAndroid(readThemeChoice());
