"use client";

import { create } from "zustand";
import { persist, type PersistStorage, type StorageValue } from "zustand/middleware";
import { defaultModeTo } from "./rentals";
import * as ops from "./tripOps";
import type { ContainerId, Day, Item, Leg, Trip } from "./types";

export { containersOf, createTrip, newDay, newId, parseTripFile } from "./tripOps";

/** How long a deleted trip can be brought back; until then the server keeps it and its vouchers. */
export const UNDO_REMOVAL_MS = 20_000;

/** A trip just deleted here, with what sync knew about it. */
interface Removed {
  trip: Trip;
  synced?: string;
  base?: Trip;
  at: number;
}

interface State {
  trips: Record<string, Trip>;
  /** updatedAt of each trip as last confirmed by the server (Drive or ~/.tripdeck). */
  synced: Record<string, string>;
  /** Each trip as last agreed with the server: the common ancestor when both sides edited it. */
  bases: Record<string, Trip>;
  /** Trips deleted here that still have to be deleted on the server. */
  deleted: string[];
  /** Trips deleted here that can still be brought back. */
  removed: Record<string, Removed>;

  saveTrip: (trip: Trip) => void;
  deleteTrip: (tripId: string) => void;
  /** Deletes a trip, with `UNDO_REMOVAL_MS` to change one's mind. */
  removeTrip: (tripId: string) => void;
  restoreTrip: (tripId: string) => void;
  /** Deletes for good the removed trips whose time to come back is over. */
  finishRemovals: (now?: number) => void;
  updateTrip: (tripId: string, patch: Partial<Omit<Trip, "id">>) => void;
  addItem: (tripId: string, item: Item, container: ContainerId, index?: number) => void;
  updateItem: (tripId: string, itemId: string, patch: Partial<Item>) => void;
  removeItem: (tripId: string, itemId: string) => void;
  setContainers: (tripId: string, containers: Record<ContainerId, string[]>) => void;
  /** Moves a card to a day or Ideas, at the end unless `index` is given. */
  moveItem: (tripId: string, itemId: string, container: ContainerId, index?: number) => void;
  /** Puts a copy of a card, without its booking, on a day or in Ideas. */
  copyItem: (tripId: string, itemId: string, container: ContainerId) => void;
  /** Reorders one container (used by "apply optimised order"). */
  setContainerOrder: (tripId: string, container: ContainerId, itemIds: string[]) => void;
  moveDay: (tripId: string, from: number, to: number) => void;
  addDay: (tripId: string) => void;
  /** Removes a day; its items go to Ideas so nothing is lost. */
  removeDay: (tripId: string, dayId: string) => void;
  updateDay: (tripId: string, dayId: string, patch: Partial<Omit<Day, "id" | "itemIds">>) => void;
  setLeg: (tripId: string, key: string, patch: Partial<Leg>) => void;

  // Sync bookkeeping (no updatedAt bump)
  receiveTrip: (trip: Trip) => void;
  /** The server now holds exactly `trip`. */
  markSynced: (trip: Trip) => void;
  /** Removes a trip that was deleted elsewhere. */
  dropTrip: (tripId: string) => void;
  clearDeleted: (tripId: string) => void;
}

const SAVE_DELAY_MS = 500;

/**
 * localStorage for the store, written at most every half second instead of on every keystroke: each
 * write turns every trip (twice, with the sync bases) into one string and blocks the page meanwhile.
 * A pending write is done at once when the tab is hidden or closed.
 */
function throttledLocalStorage<S>(): PersistStorage<S> {
  let pending: { name: string; value: StorageValue<S> } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!pending) return;
    const { name, value } = pending;
    pending = undefined;
    try {
      localStorage.setItem(name, JSON.stringify(value));
    } catch (err) {
      // Full or blocked: the trips are still on the server, only the offline copy is behind.
      console.warn("Could not save trips in this browser:", err);
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  }
  return {
    getItem: (name) => {
      if (pending?.name === name) return pending.value;
      const raw = localStorage.getItem(name);
      return raw === null ? null : (JSON.parse(raw) as StorageValue<S>);
    },
    setItem: (name, value) => {
      pending = { name, value };
      timer ??= setTimeout(flush, SAVE_DELAY_MS);
    },
    removeItem: (name) => {
      if (pending?.name === name) pending = undefined;
      localStorage.removeItem(name);
    },
  };
}

export const useStore = create<State>()(
  persist(
    (set) => {
      const mutate = (tripId: string, fn: (trip: Trip) => Trip) =>
        set((s) => {
          const trip = s.trips[tripId];
          if (!trip) return s;
          return { trips: { ...s.trips, [tripId]: ops.touch(fn(trip)) } };
        });
      /** A change of which cards follow which: routes between cards no longer next to each other go. */
      const reorder = (tripId: string, fn: (trip: Trip) => Trip) => mutate(tripId, (t) => ops.tidy(fn(t)));

      return {
        trips: {},
        synced: {},
        bases: {},
        deleted: [],
        removed: {},
        saveTrip: (trip) => set((s) => ({ trips: { ...s.trips, [trip.id]: trip } })),
        deleteTrip: (tripId) =>
          set((s) => {
            const { [tripId]: _removed, ...rest } = s.trips;
            const { [tripId]: known, ...synced } = s.synced;
            const { [tripId]: _base, ...bases } = s.bases;
            // Forgotten as synced: a copy sent back from the phone must not look deleted elsewhere.
            return { trips: rest, synced, bases, deleted: known ? [...s.deleted, tripId] : s.deleted };
          }),
        removeTrip: (tripId) =>
          set((s) => {
            const { [tripId]: trip, ...trips } = s.trips;
            if (!trip) return s;
            const { [tripId]: known, ...synced } = s.synced;
            const { [tripId]: base, ...bases } = s.bases;
            return { trips, synced, bases, removed: { ...s.removed, [tripId]: { trip, synced: known, base, at: Date.now() } } };
          }),
        restoreTrip: (tripId) =>
          set((s) => {
            const { [tripId]: back, ...removed } = s.removed;
            if (!back) return s;
            return {
              removed,
              trips: { ...s.trips, [tripId]: back.trip },
              synced: back.synced ? { ...s.synced, [tripId]: back.synced } : s.synced,
              bases: back.base ? { ...s.bases, [tripId]: back.base } : s.bases,
            };
          }),
        finishRemovals: (now = Date.now()) =>
          set((s) => {
            const over = Object.values(s.removed).filter((r) => now - r.at >= UNDO_REMOVAL_MS);
            if (!over.length) return s;
            const ids = new Set(over.map((r) => r.trip.id));
            return {
              removed: Object.fromEntries(Object.entries(s.removed).filter(([id]) => !ids.has(id))),
              deleted: [...s.deleted, ...over.filter((r) => r.synced).map((r) => r.trip.id)],
            };
          }),
        updateTrip: (tripId, patch) => mutate(tripId, (t) => ({ ...t, ...patch })),
        addItem: (tripId, item, container, index) => reorder(tripId, (t) => ops.addItem(t, item, container, index)),
        updateItem: (tripId, itemId, patch) =>
          // Somebody taking part or not changes who comes from where, like moving the card does.
          ("who" in patch ? reorder : mutate)(tripId, (t) =>
            t.items[itemId] ? { ...t, items: { ...t.items, [itemId]: { ...t.items[itemId], ...patch } } } : t,
          ),
        removeItem: (tripId, itemId) => reorder(tripId, (t) => ops.removeItem(t, itemId)),
        setContainers: (tripId, containers) => reorder(tripId, (t) => ops.withContainers(t, containers)),
        setContainerOrder: (tripId, container, itemIds) =>
          reorder(tripId, (t) => ops.withContainers(t, { [container]: itemIds })),
        moveDay: (tripId, from, to) => reorder(tripId, (t) => ops.moveDay(t, from, to)),
        moveItem: (tripId, itemId, container, index) => reorder(tripId, (t) => ops.moveItem(t, itemId, container, index)),
        copyItem: (tripId, itemId, container) => reorder(tripId, (t) => ops.copyItem(t, itemId, container)),
        addDay: (tripId) => mutate(tripId, (t) => ({ ...t, days: [...t.days, ops.newDay()] })),
        removeDay: (tripId, dayId) =>
          reorder(tripId, (t) => {
            const day = t.days.find((d) => d.id === dayId);
            if (!day || t.days.length <= (t.startDate ? 1 : 0)) return t;
            return { ...t, days: t.days.filter((d) => d.id !== dayId), ideas: [...t.ideas, ...day.itemIds] };
          }),
        updateDay: (tripId, dayId, patch) =>
          mutate(tripId, (t) => ({ ...t, days: t.days.map((d) => (d.id === dayId ? { ...d, ...patch } : d)) })),
        setLeg: (tripId, key, patch) =>
          mutate(tripId, (t) => {
            const current = t.legs[key] ?? { mode: defaultModeTo(t, key.split(">")[1], key.split(">")[0]) };
            return { ...t, legs: { ...t.legs, [key]: { ...current, ...patch } } };
          }),

        receiveTrip: (trip) =>
          set((s) => ({
            trips: { ...s.trips, [trip.id]: trip },
            synced: { ...s.synced, [trip.id]: trip.updatedAt },
            bases: { ...s.bases, [trip.id]: trip },
          })),
        markSynced: (trip) =>
          set((s) => ({ synced: { ...s.synced, [trip.id]: trip.updatedAt }, bases: { ...s.bases, [trip.id]: trip } })),
        dropTrip: (tripId) =>
          set((s) => {
            const { [tripId]: _t, ...trips } = s.trips;
            const { [tripId]: _s, ...synced } = s.synced;
            const { [tripId]: _b, ...bases } = s.bases;
            return { trips, synced, bases };
          }),
        clearDeleted: (tripId) => set((s) => ({ deleted: s.deleted.filter((id) => id !== tripId) })),
      };
    },
    {
      name: "tripdeck",
      version: 2,
      storage: throttledLocalStorage(),
      partialize: (s) => ({ trips: s.trips, synced: s.synced, bases: s.bases, deleted: s.deleted, removed: s.removed }),
      migrate: (persisted) => ({ synced: {}, bases: {}, deleted: [], removed: {}, ...(persisted as object) }) as unknown as State,
      // Rehydrated manually (useHydrated) so the server and first client render match.
      skipHydration: true,
    },
  ),
);

export function useTrip(tripId: string | null | undefined): Trip | undefined {
  return useStore((s) => (tripId ? s.trips[tripId] : undefined));
}
