import { strFromU8, strToU8, unzipSync, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { fileBase } from "./download";
import { equal, mergeTrips } from "./merge";
import { phoneFile, type PhoneCopies } from "./roundTrip";
import { HttpError } from "./server/errors";
import { assertTripId } from "./tripFiles";
import { parseTripFile, touch } from "./tripOps";
import type { Trip } from "./types";
import { assertVoucherId, extensionOf, voucherType } from "./vouchers";

/**
 * Everything the phone app keeps, as one ZIP file: a trip file for each trip, as it sends them to the
 * PC, so they can also be imported one by one, and the vouchers and photos next to them. What is only
 * for this phone (mobile/src/health.ts) is never in it.
 */
const FORMAT = "tripdeck/backup";
const VERSION = 1;
const INDEX = "backup.json";

interface BackupFile {
  path: string;
  type: string;
}

/** A voucher, ticket or journal photo: its PDF, or the picture (or pictures of its pages). */
export interface BackupVoucher {
  id: string;
  tripId: string;
  itemId: string;
  name: string;
  addedAt: string;
  original?: BackupFile;
  pages?: BackupFile[];
}

/** A voucher to put in a backup. */
export interface VoucherContent {
  id: string;
  tripId: string;
  itemId: string;
  name: string;
  addedAt: string;
  original?: Blob;
  pages: Blob[];
}

interface Index {
  format: typeof FORMAT;
  version: number;
  createdAt: string;
  trips: string[];
  vouchers: BackupVoucher[];
}

/** What is kept of a voucher: its PDF is enough, the pictures of its pages are made from it again. */
const contentOf = (v: VoucherContent) => (v.original ? [v.original] : v.pages);

export const voucherBytes = (vouchers: VoucherContent[]) =>
  vouchers.reduce((sum, v) => sum + contentOf(v).reduce((s, b) => s + b.size, 0), 0);

export const backupName = (now: Date) => `tripdeck-backup-${now.toISOString().slice(0, 10)}.zip`;

export async function makeBackup(
  trips: { trip: Trip; copies: PhoneCopies }[],
  vouchers: VoucherContent[],
  now = new Date(),
): Promise<Blob> {
  const parts: Blob[] = [];
  let failed: Error | undefined;
  // Each piece goes into a Blob at once, so the photos of a long trip are not all in memory.
  const zip = new Zip((err, chunk) => {
    if (err) failed = err;
    else parts.push(new Blob([chunk as Uint8Array<ArrayBuffer>]));
  });
  const addText = (path: string, text: string) => {
    const file = new ZipDeflate(path, { level: 6 });
    zip.add(file);
    file.push(strToU8(text), true);
  };
  const index: Index = { format: FORMAT, version: VERSION, createdAt: now.toISOString(), trips: [], vouchers: [] };

  trips.forEach(({ trip, copies }, i) => {
    const path = `trips/${i + 1}-${fileBase(trip.name)}.tripdeck.json`;
    index.trips.push(path);
    addText(path, JSON.stringify(phoneFile(trip, copies)));
  });
  for (const [i, v] of vouchers.entries()) {
    const files: BackupFile[] = [];
    for (const [p, blob] of contentOf(v).entries()) {
      const type = voucherType({ name: v.name, type: blob.type }) ?? "image/png";
      const path = `vouchers/${i + 1}-${p + 1}.${extensionOf(type)}`;
      files.push({ path, type });
      // Pictures and PDFs are compressed already.
      const file = new ZipPassThrough(path);
      zip.add(file);
      file.push(new Uint8Array(await blob.arrayBuffer()), true);
    }
    const { id, tripId, itemId, name, addedAt } = v;
    index.vouchers.push({ id, tripId, itemId, name, addedAt, ...(v.original ? { original: files[0] } : { pages: files }) });
  }
  addText(INDEX, JSON.stringify(index));
  zip.end();
  if (failed) throw failed;
  return new Blob(parts, { type: "application/zip" });
}

export interface Backup {
  createdAt: string;
  trips: { trip: Trip; copies: PhoneCopies }[];
  vouchers: BackupVoucher[];
  /** A file of the backup; undefined when it is missing or damaged. */
  read(file: BackupFile): Blob | undefined;
}

/** Whether a file is a ZIP, whatever its name and type say. */
export async function isZip(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4;
}

/** A larger text or voucher is not one of ours, and could fill the phone's memory. */
const MAX_BYTES = 100 * 1024 * 1024;

const notABackup = () => new HttpError(400, "This file is not a TripDeck backup.", "notABackup");

export async function readBackup(file: Blob): Promise<Backup> {
  const data = new Uint8Array(await file.arrayBuffer());
  const entry = (path: string): Uint8Array<ArrayBuffer> | undefined => {
    const found = unzipSync(data, { filter: (f) => f.name === path && f.originalSize <= MAX_BYTES });
    return found[path] as Uint8Array<ArrayBuffer> | undefined;
  };
  const json = (path: string): unknown => {
    const bytes = entry(path);
    if (!bytes) throw notABackup();
    return JSON.parse(strFromU8(bytes));
  };
  try {
    const index = json(INDEX) as Index;
    if (index?.format !== FORMAT) throw notABackup();
    if (index.version > VERSION) throw new HttpError(400, "This backup is from a newer TripDeck.", "newerBackup");
    const trips = index.trips.map((path) => {
      const { phone, ...trip } = parseTripFile(json(path), { keepId: true }) as Trip & { phone?: PhoneCopies };
      assertTripId(trip.id);
      return { trip, copies: { base: phone?.base, sent: phone?.sent } };
    });
    const ids = new Set(trips.map(({ trip }) => trip.id));
    const vouchers = index.vouchers.filter((v) => {
      assertVoucherId(v.id);
      return ids.has(v.tripId);
    });
    return {
      createdAt: index.createdAt,
      trips,
      vouchers,
      read: ({ path, type }) => {
        try {
          const bytes = entry(path);
          return bytes && new Blob([bytes], { type });
        } catch {
          return undefined;
        }
      },
    };
  } catch (err) {
    throw err instanceof HttpError ? err : notABackup();
  }
}

/**
 * The trip on the phone with what only the backup has, e.g. cards deleted since. Where both have
 * something, the one saved later wins; its days are the trip's days, so cards from a day it no longer
 * has go to Ideas. The same object when the backup adds nothing.
 */
export function withBackup(here: Trip, backup: Trip): Trip {
  const [newer, older] = backup.updatedAt > here.updatedAt ? [backup, here] : [here, backup];
  const days = new Set(newer.days.map((d) => d.id));
  const rest: Trip = { ...older, days: older.days.filter((d) => days.has(d.id)) };
  const nothing: Trip = {
    ...older,
    days: [],
    ideas: [],
    items: {},
    legs: {},
    expenses: undefined,
    travellers: undefined,
    emergency: undefined,
    packing: undefined,
    tasks: undefined,
    journal: undefined,
  };
  const merged = mergeTrips(nothing, newer, rest);
  return equal({ ...merged, updatedAt: "" }, { ...here, updatedAt: "" }) ? here : touch(merged);
}

export interface RestoreStep {
  trip: Trip;
  copies: PhoneCopies;
  /** Not on the phone; adds to the trip there; or the phone has it all. */
  kind: "new" | "merge" | "same";
  /** The phone's trip is the newer one. */
  newerHere: boolean;
  /** The vouchers the phone doesn't have. */
  vouchers: BackupVoucher[];
}

/** What restoring will do to each trip. Nothing is ever deleted. */
export function planRestore(backup: Backup, here: Record<string, Trip>, voucherIds: ReadonlySet<string>): RestoreStep[] {
  return backup.trips.map(({ trip, copies }) => {
    const mine = Object.hasOwn(here, trip.id) ? here[trip.id] : undefined;
    const vouchers = backup.vouchers.filter((v) => v.tripId === trip.id && !voucherIds.has(v.id));
    const restored = mine ? withBackup(mine, trip) : trip;
    const kind = !mine ? "new" : restored !== mine || vouchers.length ? "merge" : "same";
    return { trip: restored, copies, kind, newerHere: !!mine && mine.updatedAt > trip.updatedAt, vouchers };
  });
}
