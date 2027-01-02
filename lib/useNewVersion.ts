"use client";

import { useEffect, useState } from "react";
import { LATEST_RELEASE_API } from "./about";
import { isNewer } from "./version";

const KEY = "tripdeck.latestVersion";
const DAY_MS = 24 * 3600_000;

/** GitHub's latest release when it is newer than `version`. Asked once a day; quiet when offline. */
export function useNewVersion(version: string | undefined): string | undefined {
  const [latest, setLatest] = useState<string>();
  useEffect(() => {
    if (!version) return;
    let gone = false;
    const check = async () => {
      let saved: { at: number; latest: string } | undefined;
      try {
        saved = JSON.parse(localStorage.getItem(KEY) ?? "null") ?? undefined;
      } catch {
        // storage blocked or unreadable: ask
      }
      if (!saved || Math.abs(Date.now() - saved.at) > DAY_MS) {
        const res = await fetch(LATEST_RELEASE_API, { signal: AbortSignal.timeout(10_000) });
        if (!res.ok) return;
        saved = { at: Date.now(), latest: String(((await res.json()) as { tag_name?: string }).tag_name) };
        try {
          localStorage.setItem(KEY, JSON.stringify(saved));
        } catch {
          // storage blocked: asked again next time
        }
      }
      if (!gone) setLatest(saved.latest);
    };
    check().catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [version]);
  return latest && isNewer(latest, version) ? latest : undefined;
}
