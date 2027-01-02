import { Preferences } from "@capacitor/preferences";
import type { PersistStorage, StorageValue } from "zustand/middleware";
import { copiesAfterImport, type PhoneCopies } from "@/lib/roundTrip";
import { useStore } from "@/lib/store";
import { touch } from "@/lib/tripOps";
import type { Trip } from "@/lib/types";

// The trips live in the same store as on the desktop (lib/store.ts), so the same dialogs edit them.
// Here it is kept in the app's own SharedPreferences: it survives restarts and works offline.
// In a desktop browser (bun run dev:mobile) Preferences falls back to localStorage.
type Trips = Record<string, Trip>;
type Saved = Pick<ReturnType<typeof useStore.getState>, "trips" | "synced" | "bases" | "deleted">;

const TRIPS = "trips";
/** Each trip as it last came from the PC, to merge the phone's changes with the PC's (lib/roundTrip.ts). */
const BASES = "bases";
/** What Google Drive has (lib/sync.ts): the version of each trip there, and deletions still to do. */
const SYNC = "sync";
/** Each trip as it was last sent to the PC. */
const SENT = "sent";
const SAVE_DELAY_MS = 500;

async function read<T = Trips>(key: string): Promise<T | undefined> {
  const { value } = await Preferences.get({ key });
  if (!value) return undefined;
  try {
    return JSON.parse(value) as T;
  } catch {
    return undefined;
  }
}

/** The saved trips as text, when they could not be read: see App.tsx. */
export let damagedTrips: string | undefined;

/**
 * The trips; when they can't be read, each as it last came from the PC or Drive. The unreadable text is
 * kept under a key of its own first, as the next save replaces it.
 */
async function readTrips(): Promise<Trips> {
  const trips = await read(TRIPS);
  if (trips) return trips;
  const { value } = await Preferences.get({ key: TRIPS });
  if (!value) return {};
  await Preferences.set({ key: `${TRIPS}.damaged.${Date.now()}`, value });
  damagedTrips = value;
  const rescued = (await read(BASES)) ?? {};
  await Preferences.set({ key: TRIPS, value: JSON.stringify(rescued) });
  return rescued;
}

let pending: Saved | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let savedBases: Trips | undefined;

let saving: Promise<void> = Promise.resolve();

async function save({ trips, bases, synced, deleted }: Saved) {
  await Preferences.set({ key: TRIPS, value: JSON.stringify(trips) });
  if (bases !== savedBases) {
    await Preferences.set({ key: BASES, value: JSON.stringify(bases) });
    savedBases = bases;
  }
  await Preferences.set({ key: SYNC, value: JSON.stringify({ synced, deleted }) });
}

/**
 * Writes what changed at once: also when the app goes to the background, where Android may end it.
 * In this order, one after another: if it is ended halfway, a trip may look edited here and be merged
 * again, but an old trip never looks like the one on Drive.
 */
function flush() {
  clearTimeout(timer);
  timer = undefined;
  if (!pending) return;
  const next = pending;
  pending = undefined;
  saving = saving.then(() => save(next)).catch((err) => console.warn("Could not save the trips:", err));
}

const phoneStorage: PersistStorage<unknown> = {
  getItem: async (): Promise<StorageValue<Saved>> => {
    const trips = await readTrips();
    // Before trips could be edited here, each one was exactly as it came from the PC.
    const bases = (await read(BASES)) ?? trips;
    const sync = await read<Pick<Saved, "synced" | "deleted">>(SYNC);
    return { state: { trips, bases, synced: sync?.synced ?? {}, deleted: sync?.deleted ?? [] }, version: 2 };
  },
  setItem: (_name, { state }) => {
    pending = state as Saved;
    timer ??= setTimeout(flush, SAVE_DELAY_MS);
  },
  removeItem: () => undefined,
};

let sent: Trips = {};

/** Loads the trips into the store, once, before anything is shown. */
export async function loadTrips(): Promise<void> {
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  window.addEventListener("pagehide", flush);
  useStore.persist.setOptions({ storage: phoneStorage });
  sent = (await read(SENT)) ?? {};
  await useStore.persist.rehydrate();
}

export function copiesOf(tripId: string): PhoneCopies {
  return { base: useStore.getState().bases[tripId], sent: sent[tripId] };
}

function saveSent(next: Trips) {
  sent = next;
  Preferences.set({ key: SENT, value: JSON.stringify(sent) }).catch((err) => console.warn("Could not save what was sent:", err));
}

export function markSent(trip: Trip) {
  saveSent({ ...sent, [trip.id]: trip });
}

/**
 * Imports `file` from the PC with `merge`, which keeps the changes made here, and remembers it as their
 * common version. A trip synced with Drive already has what an older file holds, and a newer one is an
 * edit like any other: what Drive has stays the common version.
 */
export function importFromPc(file: Trip, merge: (copies: PhoneCopies) => Trip) {
  const { synced, bases, saveTrip } = useStore.getState();
  if (synced[file.id]) {
    if (file.updatedAt > bases[file.id].updatedAt) saveTrip(touch(merge(copiesOf(file.id))));
    return;
  }
  const trip = merge(copiesOf(file.id));
  const { [trip.id]: before, ...others } = sent;
  const { sent: still } = copiesAfterImport(file, { sent: before });
  if (before && !still) saveSent(others);
  useStore.setState((s) => ({ trips: { ...s.trips, [trip.id]: trip }, bases: { ...s.bases, [trip.id]: file } }));
}

/** Deletes the trip here and, when it is synced, on Drive. */
export function forgetTrip(tripId: string) {
  useStore.getState().deleteTrip(tripId);
  const { [tripId]: _sent, ...rest } = sent;
  saveSent(rest);
}

/** Puts a trip from a backup on the phone; a new one with what it had in common with the PC. */
export function restoreTrip({ trip, copies, kind }: { trip: Trip; copies: PhoneCopies; kind: "new" | "merge" | "same" }) {
  // Deleted here a moment ago, with Drive not told yet: it stays there too.
  useStore.getState().clearDeleted(trip.id);
  if (kind === "merge") return useStore.getState().saveTrip(trip);
  const { base, sent: last } = copies;
  if (last) saveSent({ ...sent, [trip.id]: last });
  useStore.setState((s) => ({
    trips: { ...s.trips, [trip.id]: trip },
    bases: base ? { ...s.bases, [trip.id]: base } : s.bases,
  }));
}
