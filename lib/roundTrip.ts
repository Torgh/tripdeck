import { equal, mergeTrips } from "./merge";
import { parseTripFile, touch } from "./tripOps";
import type { Trip } from "./types";

/**
 * A trip travels between the PC and the phone as a file, and can be edited on both. Each side merges
 * the other's file as a three-way merge, so neither loses its changes:
 *
 * - the phone keeps the trip as it last came from the PC (`base`) and as it last went there (`sent`),
 *   and puts both in the files it sends;
 * - the PC notes in `Trip.mergedFrom` which of the phone's files it has merged. When that is the one
 *   last sent, it is the common ancestor; otherwise `base` is.
 */
export interface PhoneCopies {
  base?: Trip;
  sent?: Trip;
}

type PhoneFile = Trip & { phone: PhoneCopies };

/** What the phone sends to the PC: the trip, with what it was before the phone's changes. */
export function phoneFile(trip: Trip, { base, sent }: PhoneCopies): PhoneFile {
  return { ...trip, phone: { base, sent } };
}

/** The version both sides had, for merging `phone`'s copies with the PC's trip. */
function ancestor(copies: PhoneCopies, pc: Trip): Trip {
  if (copies.sent && pc.mergedFrom === copies.sent.updatedAt) return copies.sent;
  // A trip made on the phone has no version from the PC: keep what either side has.
  return copies.base ?? { ...pc, days: [], ideas: [], items: {}, legs: {}, expenses: {} };
}

/**
 * On the PC: a trip file being imported. One sent from the phone updates the trip it came from (or
 * brings a trip made on the phone); any other file becomes a new trip.
 */
export function importOnPc(json: unknown, trips: Record<string, Trip>): Trip {
  const copies = (json as Partial<PhoneFile> | null)?.phone;
  if (!copies || typeof copies !== "object") return parseTripFile(json);
  const { phone: _phone, ...file } = parseTripFile(json, { keepId: true }) as PhoneFile;
  const here = trips[file.id];
  const merged = here ? mergeTrips(ancestor(copies, here), file, here) : file;
  return touch({ ...merged, mergedFrom: file.updatedAt });
}

/** On the phone: a trip file from the PC, merged with the changes made on the phone since. */
export function importOnPhone(json: unknown, here: Trip | undefined, copies: PhoneCopies): Trip {
  const file = tripFromPc(json);
  if (!here || here.id !== file.id) return file;
  const merged = mergeTrips(ancestor(copies, file), here, file);
  return equal({ ...merged, updatedAt: "" }, { ...file, updatedAt: "" }) ? file : touch(merged);
}

/**
 * What the phone keeps after importing `file` from the PC. Once the PC has merged what was last sent,
 * the file is the newer common version, so `sent` is dropped: left in place, it would be taken for the
 * ancestor again and bring back cards deleted since.
 */
export function copiesAfterImport(file: Trip, { sent }: PhoneCopies): PhoneCopies {
  return { base: file, sent: sent && file.mergedFrom === sent.updatedAt ? undefined : sent };
}

/** The trip in a file as it is there, without what another phone may have added. */
export function tripFromPc(json: unknown): Trip {
  const { phone: _phone, ...trip } = parseTripFile(json, { keepId: true }) as PhoneFile;
  return trip;
}
