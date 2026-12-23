import { Preferences } from "@capacitor/preferences";
import type { PersistStorage, StorageValue } from "zustand/middleware";
import { copiesAfterImport, type PhoneCopies } from "@/lib/roundTrip";
import { useStore } from "@/lib/store";
import type { Trip } from "@/lib/types";

// The trips live in the same store as on the desktop (lib/store.ts), so the same dialogs edit them.
// Here it is kept in the app's own SharedPreferences: it survives restarts and works offline.
// In a desktop browser (bun run dev:mobile) Preferences falls back to localStorage.
type Trips = Record<string, Trip>;
type Saved = Pick<ReturnType<typeof useStore.getState>, "trips" | "synced" | "bases" | "deleted">;

const TRIPS = "trips";
/** Each trip as it last came from the PC, to merge the phone's changes with the PC's (lib/roundTrip.ts). */
const BASES = "bases";
/** Each trip as it was last sent to the PC. */
const SENT = "sent";
const SAVE_DELAY_MS = 500;

async function read(key: string): Promise<Trips | undefined> {
  const { value } = await Preferences.get({ key });
  if (!value) return undefined;
  try {
    return JSON.parse(value) as Trips;
  } catch {
    return undefined;
  }
}

let pending: Saved | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let savedBases: Trips | undefined;

/** Writes what changed at once: also when the app goes to the background, where Android may end it. */
function flush() {
  clearTimeout(timer);
  timer = undefined;
  if (!pending) return;
  const { trips, bases } = pending;
  pending = undefined;
  const writes = [Preferences.set({ key: TRIPS, value: JSON.stringify(trips) })];
  if (bases !== savedBases) {
    savedBases = bases;
    writes.push(Preferences.set({ key: BASES, value: JSON.stringify(bases) }));
  }
  Promise.all(writes).catch((err) => console.warn("Could not save the trips:", err));
}

const phoneStorage: PersistStorage<unknown> = {
  getItem: async (): Promise<StorageValue<Saved>> => {
    const trips = (await read(TRIPS)) ?? {};
    // Before trips could be edited here, each one was exactly as it came from the PC.
    const bases = (await read(BASES)) ?? trips;
    return { state: { trips, bases, synced: {}, deleted: [] }, version: 2 };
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

/** Keeps `trip` (merged with the changes made here) and what came from the PC, `file`, as their common version. */
export function keepImported(trip: Trip, file: Trip) {
  const { [trip.id]: before, ...others } = sent;
  const { sent: still } = copiesAfterImport(file, { sent: before });
  if (before && !still) saveSent(others);
  useStore.setState((s) => ({ trips: { ...s.trips, [trip.id]: trip }, bases: { ...s.bases, [trip.id]: file } }));
}

export function forgetTrip(tripId: string) {
  useStore.getState().dropTrip(tripId);
  const { [tripId]: _sent, ...rest } = sent;
  saveSent(rest);
}
