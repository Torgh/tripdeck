import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { gitVersion } from "../lib/gitVersion";
import { THEME_INIT_SCRIPT } from "../lib/theme";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// The phone app: a static React build that Capacitor wraps into an Android app (see capacitor.config.ts).
export default defineConfig({
  root: here("./"),
  base: "./",
  // For a desktop browser; the installed app shows the version Android has for it.
  define: { "process.env.TRIPDECK_VERSION": JSON.stringify(gitVersion(here("../"))) },
  plugins: [
    react(),
    // The saved light / dark choice before the first paint, as in the desktop app's layout.
    { name: "theme-init", transformIndexHtml: () => [{ tag: "script", children: THEME_INIT_SCRIPT, injectTo: "head-prepend" as const }] },
  ],
  // Shares the trip logic in lib/ with the desktop app, under the same "@/lib/..." imports.
  resolve: { alias: { "@": here("../") } },
  // The desktop app's browser key (.env.local) also gives the phone Google's map tiles. Only that one
  // variable is exposed; without it the app uses OpenFreeMap.
  envDir: here("../"),
  envPrefix: ["VITE_", "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY"],
  build: {
    outDir: here("./dist"),
    emptyOutDir: true,
    target: "es2022",
    // The map (MapView, loaded only when it opens) is mostly MapLibre itself, ~1 MB, and is read from
    // the phone, not downloaded. Warn above that, so a really oversized chunk still stands out.
    chunkSizeWarningLimit: 1200,
  },
  // Reachable from the emulator (10.0.2.2) and phones on the same Wi-Fi for live reload.
  server: { host: true, port: 5173, strictPort: true },
});
