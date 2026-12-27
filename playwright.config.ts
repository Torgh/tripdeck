import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const DESKTOP = "http://127.0.0.1:3210";
const PHONE = "http://127.0.0.1:3211";
const PHONE_DIST = "../node_modules/.cache/e2e-phone";

/** No keys and no cloud folder, whatever .env.local and the system say: the same app everywhere. */
const CLEAN = {
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  GOOGLE_MAPS_API_KEY: "",
  NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: "",
  NEXT_PUBLIC_GOOGLE_MAP_ID: "",
  ANTHROPIC_API_KEY: "",
  APP_PASSWORD: "",
  TRIPDECK_ONEDRIVE_FOLDER: "",
  OneDrive: "",
  OneDriveConsumer: "",
  OneDriveCommercial: "",
  NEXT_TELEMETRY_DISABLED: "1",
  // Trips made by the tests never reach the real ones.
  TRIPDECK_HOME: path.join(os.tmpdir(), "tripdeck-e2e"),
};

// The production build of both apps, on ports of their own. A server that is already running there is
// never reused: the tests delete every trip they find.
export default defineConfig({
  testDir: "e2e",
  // The desktop tests share one trip store.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: { locale: "en-GB", timezoneId: "Europe/Warsaw", trace: "retain-on-failure", serviceWorkers: "block" },
  projects: [
    { name: "desktop", testMatch: "desktop.spec.ts", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, baseURL: DESKTOP } },
    { name: "phone", testMatch: "phone.spec.ts", use: { ...devices["Pixel 7"], baseURL: PHONE } },
  ],
  webServer: [
    {
      command: "bun run build && bunx next start -H 127.0.0.1 -p 3210",
      url: DESKTOP,
      env: CLEAN,
      timeout: 240_000,
      reuseExistingServer: false,
    },
    {
      command: `bun run build:mobile --outDir ${PHONE_DIST} && bunx vite preview --config mobile/vite.config.mts --outDir ${PHONE_DIST} --host 127.0.0.1 --port 3211`,
      url: PHONE,
      env: CLEAN,
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
