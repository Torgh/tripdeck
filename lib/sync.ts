"use client";

import { errorText } from "./errorText";
import type { ErrorCode } from "./server/errors";
import { useEffect } from "react";
import { create } from "zustand";
import { ApiError } from "./api";
import { DOWNLOADS, eachLimit } from "./eachLimit";
import { mergeTrips } from "./merge";
import type { StorageKind } from "./configStatus";
import { useStore } from "./store";
import { touch } from "./tripOps";
import type { Trip } from "./types";

export type SyncState =
  | { status: "idle" | "syncing" }
  | { status: "ok"; storage: StorageKind; email?: string; at: number }
  | { status: "error"; message: string };

export const useSyncState = create<{ state: SyncState; set: (s: SyncState) => void }>((set) => ({
  state: { status: "idle" },
  set: (state) => set({ state }),
}));

interface Summary {
  id: string;
  updatedAt: string;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  } catch {
    throw new ApiError("Offline – changes are kept in this browser.", 0);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: ErrorCode };
  if (!res.ok) throw new ApiError(errorText({ message: data.error, code: data.code }), res.status);
  return data;
}

/** Where trips are synced to: TripDeck's own server on the PC; the phone app talks to Google Drive itself. */
export interface TripRemote {
  list(): Promise<{ storage: StorageKind; email?: string; trips: Summary[] }>;
  get(id: string): Promise<Trip>;
  /** Saves the trip if it is still the version `base` names there; otherwise returns what is there now. */
  put(trip: Trip, base?: string): Promise<{ current?: Trip }>;
  delete(id: string): Promise<void>;
  /**
   * The first sync with a storage: a trip that is both here and there. Returns what to keep here.
   * Without it the newer copy wins.
   */
  join?(here: Trip, there: Trip): Trip;
}

const server: TripRemote = {
  list: () => api("/api/trips"),
  get: async (id) => (await api<{ trip: Trip }>(`/api/trips/${id}`)).trip,
  async put(trip, base) {
    const res = await fetch(`/api/trips/${trip.id}${base ? `?base=${encodeURIComponent(base)}` : ""}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(trip),
    }).catch(() => {
      throw new ApiError("Offline – changes are kept in this browser.", 0);
    });
    if (res.ok) return {};
    const data = (await res.json().catch(() => ({}))) as { error?: string; code?: ErrorCode; trip?: Trip };
    if (res.status !== 409 || !data.trip) throw new ApiError(errorText({ message: data.error, code: data.code }), res.status);
    return { current: data.trip };
  },
  delete: (id) => api(`/api/trips/${id}`, { method: "DELETE" }),
};

let remote: TripRemote = server;

/** Syncs with something other than TripDeck's own server. */
export function syncWith(other: TripRemote) {
  remote = other;
}

let running: Promise<void> | undefined;

/**
 * Two-way sync between this browser and the server store (~/.tripdeck/trips, Google Drive or
 * OneDrive, as chosen in Settings). Edits made by Claude through MCP show up here and edits made
 * here are visible to Claude; when both sides changed a trip, push() merges them.
 */
export function syncNow(): Promise<void> {
  running ??= syncOnce().finally(() => (running = undefined));
  return running;
}

async function syncOnce() {
  const ui = useSyncState.getState();
  if (ui.state.status === "idle") ui.set({ status: "syncing" });
  try {
    const listed = await remote.list();
    await startOverIfStorageChanged(`${listed.storage}:${listed.email ?? ""}`, listed.trips);
    useStore.getState().finishRemovals();
    const s = useStore.getState();
    /** Deleted here, the server just does not know yet. */
    const gone = (id: string) => s.deleted.includes(id) || !!useStore.getState().removed[id];

    for (const id of s.deleted) {
      await remote.delete(id);
      useStore.getState().clearDeleted(id);
    }

    const remoteById = new Map(listed.trips.map((t) => [t.id, t.updatedAt]));
    /** The trip here when it has edits the server lacks: those are uploaded, not replaced by a download. */
    const editedHere = (r: Summary) => {
      const { trips, synced } = useStore.getState();
      const local = trips[r.id];
      const edited = !!local && local.updatedAt !== synced[r.id];
      return edited && (synced[r.id] || local.updatedAt > r.updatedAt) ? local : undefined;
    };
    await eachLimit(listed.trips, DOWNLOADS, async (r) => {
      const { trips, synced } = useStore.getState();
      const local = trips[r.id];
      if (gone(r.id) || editedHere(r) || (local && r.updatedAt === synced[r.id])) return;
      const trip = await remote.get(r.id);
      // Skip if the user edited it locally while we were downloading; the next sync merges.
      if (gone(r.id)) return;
      const now = useStore.getState().trips[r.id];
      if (!now || now.updatedAt === local?.updatedAt) useStore.getState().receiveTrip(trip);
    });
    // Uploads one by one: two new files at once could each create the folder on Drive.
    for (const r of listed.trips) {
      const local = gone(r.id) ? undefined : editedHere(r);
      // push() merges in whatever changed on the server since `synced`.
      if (local) await push(local);
    }

    for (const local of Object.values(useStore.getState().trips)) {
      if (remoteById.has(local.id)) continue;
      // Known to the server before but gone now: it was deleted elsewhere.
      if (useStore.getState().synced[local.id]) useStore.getState().dropTrip(local.id);
      else await push(local);
    }

    ui.set({ status: "ok", storage: listed.storage, email: listed.email, at: Date.now() });
  } catch (err) {
    ui.set({ status: "error", message: errorText(err as Error) });
  }
}

const STORAGE_KEY = "tripdeck.syncTarget";

/**
 * After switching storage (this PC, Google Drive, OneDrive or another account) the new target has never
 * seen our trips. Forget what was synced so they get uploaded instead of looking "deleted".
 */
async function startOverIfStorageChanged(target: string, there: Summary[]) {
  const { join } = remote;
  try {
    if (localStorage.getItem(STORAGE_KEY) === target) return;
    if (!join) localStorage.setItem(STORAGE_KEY, target);
  } catch {
    return;
  }
  if (!join) return useStore.setState({ synced: {}, bases: {}, deleted: [], removed: {} });

  // The bases stay: they are what a trip here has in common with the one there.
  useStore.setState({ synced: {}, deleted: [], removed: {} });
  await eachLimit(there, DOWNLOADS, async ({ id }) => {
    if (!useStore.getState().trips[id]) return;
    const trip = await remote.get(id);
    useStore.setState((s) =>
      s.trips[id]
        ? {
            trips: { ...s.trips, [id]: join(s.trips[id], trip) },
            synced: { ...s.synced, [id]: trip.updatedAt },
            bases: { ...s.bases, [id]: trip },
          }
        : s,
    );
  });
  // Only now: when interrupted, the next sync joins the rest.
  localStorage.setItem(STORAGE_KEY, target);
}

/** Forgets the storage synced with so far (the account was disconnected); the trips stay here. */
export function forgetStorage() {
  localStorage.removeItem(STORAGE_KEY);
  useStore.setState({ synced: {}, deleted: [], removed: {} });
  useSyncState.getState().set({ status: "idle" });
}

const MAX_MERGES = 3;

/**
 * Uploads a trip edited here. The server refuses it when the trip changed there since this
 * browser last saw it – typically Claude adding cards through MCP while the board recomputed a route.
 * Then both edits are merged and the result is uploaded instead, so neither side's changes are lost.
 */
async function push(trip: Trip) {
  for (let attempt = 0; attempt <= MAX_MERGES; attempt++) {
    const base = useStore.getState().synced[trip.id];
    const { current } = await remote.put(trip, base);
    if (!current) {
      useStore.getState().markSynced(trip);
      return;
    }
    trip = adoptMerge(current);
  }
  throw new ApiError("The trip keeps changing elsewhere – try again in a moment.", 409);
}

/** Merges the latest local copy with the server's `remote`, which becomes the new common ancestor. */
function adoptMerge(remote: Trip): Trip {
  const { trips, bases } = useStore.getState();
  const local = trips[remote.id];
  if (!local) return remote;
  const base = bases[remote.id];
  // Without a common ancestor (older data) fall back to the newer copy winning.
  const merged = base ? mergeTrips(base, local, remote) : local.updatedAt > remote.updatedAt ? local : remote;
  const next = touch(merged);
  useStore.setState((s) => ({
    trips: { ...s.trips, [remote.id]: next },
    synced: { ...s.synced, [remote.id]: remote.updatedAt },
    bases: { ...s.bases, [remote.id]: remote },
  }));
  return next;
}

const POLL_MS = 15_000;
const PUSH_DELAY_MS = 1_500;

/**
 * Keeps the store in sync: on load, on focus, every 15 s (`pollMs`) while the tab is visible, and shortly after
 * local edits. A tab in the background doesn't poll – it catches up as soon as it is shown again.
 */
export function useServerSync(enabled: boolean, pollMs = POLL_MS) {
  useEffect(() => {
    if (!enabled) return;
    syncNow();
    let pushTimer: ReturnType<typeof setTimeout> | undefined;
    const onFocus = () => {
      if (document.visibilityState === "visible") return void syncNow();
      // Leaving right after an edit: upload it now, the timer may not get to run.
      if (pushTimer) pushNow();
    };
    const pushNow = () => {
      clearTimeout(pushTimer);
      pushTimer = undefined;
      void syncNow();
    };
    const timer = setInterval(() => document.visibilityState === "visible" && syncNow(), pollMs);
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);

    const unsubscribe = useStore.subscribe((s, prev) => {
      const changed =
        s.deleted !== prev.deleted ||
        Object.values(s.trips).some((t) => prev.trips[t.id] !== t && s.synced[t.id] !== t.updatedAt);
      if (!changed) return;
      clearTimeout(pushTimer);
      pushTimer = setTimeout(pushNow, PUSH_DELAY_MS);
    });

    return () => {
      clearInterval(timer);
      clearTimeout(pushTimer);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      unsubscribe();
    };
  }, [enabled, pollMs]);
}
