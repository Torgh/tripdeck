"use client";

import Link from "next/link";
import { STORAGE_LABEL } from "@/lib/configStatus";
import { useHydrated } from "@/lib/hooks";
import { useServerSync, useSyncState } from "@/lib/sync";
import { useT } from "@/lib/useLang";
import { Icon } from "./Icon";

/** Mounted once in the layout: hydrates the local store and keeps it in sync with the server. */
export function SyncAgent() {
  const hydrated = useHydrated();
  useServerSync(hydrated);
  return null;
}

/** Where trips are saved and whether the last sync worked: a quiet status line, linking to the settings. */
export function SyncBadge() {
  const t = useT();
  const state = useSyncState((s) => s.state);
  const label =
    state.status === "ok"
      ? state.storage === "local"
        ? t("sync.savedLocal")
        : `${STORAGE_LABEL[state.storage]}${state.email ? ` · ${state.email}` : ""}`
      : state.status === "error"
        ? t("sync.notSynced")
        : t("sync.syncing");
  const icon = state.status === "error" ? "warn" : state.status === "ok" && state.storage !== "local" ? "cloud" : "check";
  return (
    <Link
      href="/settings"
      className={`sync-status ${state.status}`}
      title={state.status === "error" ? state.message : t("sync.settings")}
    >
      <Icon name={icon} size={15} />
      <span className="label">{label}</span>
    </Link>
  );
}
