/** "system" follows the operating system's light / dark setting. */
export type ThemeChoice = "system" | "light" | "dark";
export type Theme = "light" | "dark";

export const THEME_CHOICES: ThemeChoice[] = ["system", "light", "dark"];

/** localStorage key; the choice is per browser, like the trips' local copy. */
export const THEME_KEY = "tripdeck-theme";
export const DARK_QUERY = "(prefers-color-scheme: dark)";

/** The browser's or the installed app's title bar: the accent on light, the page (--bg in palette.css) on dark. */
export const BAR_COLOR: Record<Theme, string> = { light: "#0e7490", dark: "#120d1e" };

export function parseThemeChoice(value: string | null | undefined): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system";
}

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): Theme {
  return choice === "system" ? (systemDark ? "dark" : "light") : choice;
}

/**
 * Runs in <head> before the first paint, so a saved Light / Dark choice never flashes the other
 * theme. CSS reads `data-theme` on <html>; without it the system setting applies.
 */
export const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
