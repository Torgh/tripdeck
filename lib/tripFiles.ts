import type { StorageKind } from "./configStatus";
import { HttpError } from "./server/errors";
import type { Trip } from "./types";

export interface TripSummary {
  id: string;
  name: string;
  updatedAt: string;
  /** For listing trips without downloading each one; missing on Drive files saved before they existed. */
  destination?: string;
  startDate?: string;
  days?: number;
  cards?: number;
  /** Whether it has a picture of its own on the trip list. */
  cover?: boolean;
}

export function summaryOf(trip: Trip): Required<Omit<TripSummary, "startDate">> & Pick<TripSummary, "startDate"> {
  return {
    id: trip.id,
    name: trip.name,
    updatedAt: trip.updatedAt,
    destination: trip.destination ?? "",
    startDate: trip.startDate,
    days: trip.days.length,
    cards: Object.keys(trip.items).length,
    cover: !!trip.cover,
  };
}

export interface TripStore {
  kind: StorageKind;
  /** Where the trips are, for people: a folder path or "My Drive › TripDeck". */
  location: string;
  list(): Promise<TripSummary[]>;
  get(id: string): Promise<Trip | undefined>;
  put(trip: Trip): Promise<void>;
  delete(id: string): Promise<void>;
}

export const TRIP_ID = /^[\w-]{1,40}$/;

export function assertTripId(id: string) {
  if (!TRIP_ID.test(id)) throw new HttpError(400, "Invalid trip id.");
}

/** The folder name people see in OneDrive and Google Drive. */
export const CLOUD_FOLDER = "TripDeck";

/**
 * "Malta trip (abc123).tripdeck.json" – readable in a file browser, unique per trip, and the same
 * format as Export → JSON so the file can be imported directly. Strips characters OneDrive and
 * Windows reject.
 */
export function tripFileName(trip: Pick<Trip, "id" | "name">): string {
  const base =
    trip.name
      .normalize("NFC")
      .replace(/[\\/:*?"<>|#%\u0000-\u001f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60)
      .trim() || "Trip";
  return `${base} (${trip.id}).tripdeck.json`;
}

export const tripJson = (trip: Trip) => JSON.stringify(trip, null, 2);
