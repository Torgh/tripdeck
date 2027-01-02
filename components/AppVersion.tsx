"use client";

import { RELEASES_URL } from "@/lib/about";
import { useNewVersion } from "@/lib/useNewVersion";
import { useT } from "@/lib/useLang";
import { versionLabel } from "@/lib/version";

/** "TripDeck 1.12.1", and a link when a newer release is out. */
export function AppVersion({ version = process.env.TRIPDECK_VERSION }: { version?: string }) {
  const t = useT();
  const newer = useNewVersion(version);
  const label = versionLabel(version);
  if (!label) return null;
  return (
    <span className="app-version">
      TripDeck {label}
      {newer && (
        <>
          {" · "}
          <a href={RELEASES_URL} target="_blank" rel="noreferrer">
            {t("common.newVersion", { version: newer })}
          </a>
        </>
      )}
    </span>
  );
}
