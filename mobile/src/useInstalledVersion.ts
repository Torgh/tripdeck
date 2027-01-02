import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useEffect, useState } from "react";

/** The version Android has for the installed app; in a desktop browser the one it was built from. */
export function useInstalledVersion(): string | undefined {
  const [version, setVersion] = useState(Capacitor.isNativePlatform() ? "" : process.env.TRIPDECK_VERSION);
  useEffect(() => {
    if (Capacitor.isNativePlatform()) void App.getInfo().then((info) => setVersion(info.version), () => undefined);
  }, []);
  return version;
}
