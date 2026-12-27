import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { StorageKind } from "../configStatus";
import { DriveStore } from "../driveStore";
import { DOWNLOADS } from "../eachLimit";
import { assertTripId, CLOUD_FOLDER, summaryOf, TRIP_ID, tripFileName, type TripStore, type TripSummary } from "../tripFiles";
import type { Trip } from "../types";
import { accessToken, cloudAccount, GOOGLE_DRIVE_FILE_SCOPE, hasScope } from "./cloudAuth";
import { DATA_DIR, readConfig, readJson, writeJson } from "./config";
import { HttpError } from "./errors";

export { forgetDriveListings } from "../driveStore";
export { assertTripId, CLOUD_FOLDER, summaryOf, tripFileName, type TripStore, type TripSummary } from "../tripFiles";

interface FileEntry {
  file: string;
  mtimeMs: number;
  size: number;
  summary?: TripSummary;
}

/** Parsed summaries per file, re-read only when the file changes (the browser polls every 15 s). */
const folderCache = new Map<string, FileEntry>();

/**
 * Trips as JSON files in a folder: ~/.tripdeck/trips, or TripDeck inside the OneDrive folder that
 * the OneDrive app syncs. A trip's file is found by the id inside it, so renamed files and OneDrive's
 * conflict copies ("… (abc)-MY-PC.tripdeck.json") still work; the newest copy wins.
 */
export class FolderStore implements TripStore {
  constructor(
    public kind: "local" | "onedrive",
    private dir: string,
    /** "<id>.json" in ~/.tripdeck/trips (as before), readable names in OneDrive. */
    private nameOf: (trip: Trip) => string,
  ) {}

  get location() {
    return this.dir;
  }

  private entries(): FileEntry[] {
    if (!fs.existsSync(this.dir)) return [];
    const out: FileEntry[] = [];
    for (const name of fs.readdirSync(this.dir)) {
      if (!name.endsWith(".json")) continue;
      const file = path.join(this.dir, name);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(file);
      } catch {
        continue; // Deleted or renamed meanwhile.
      }
      if (!stat.isFile()) continue;
      let entry = folderCache.get(file);
      if (!entry || entry.mtimeMs !== stat.mtimeMs || entry.size !== stat.size) {
        const trip = readJson<Trip>(file);
        const valid = typeof trip?.id === "string" && TRIP_ID.test(trip.id);
        entry = {
          file,
          mtimeMs: stat.mtimeMs,
          size: stat.size,
          summary: valid ? summaryOf(trip) : undefined,
        };
        folderCache.set(file, entry);
      }
      out.push(entry);
    }
    return out;
  }

  /** Every file holding this trip, newest first. */
  private filesOf(id: string) {
    assertTripId(id);
    return this.entries()
      .filter((e) => e.summary?.id === id)
      .sort((a, b) => b.summary!.updatedAt.localeCompare(a.summary!.updatedAt));
  }

  async list() {
    const newest = new Map<string, TripSummary>();
    for (const { summary } of this.entries()) {
      if (!summary) continue;
      const seen = newest.get(summary.id);
      if (!seen || summary.updatedAt > seen.updatedAt) newest.set(summary.id, summary);
    }
    return [...newest.values()];
  }

  async get(id: string) {
    const [newest] = this.filesOf(id);
    return newest && readJson<Trip>(newest.file);
  }

  async put(trip: Trip) {
    const others = this.filesOf(trip.id);
    const file = path.join(this.dir, this.nameOf(trip));
    writeJson(file, trip);
    // Drop older copies (the old name after a rename, outdated conflict copies); keep newer ones.
    for (const e of others) {
      if (e.file !== file && e.summary!.updatedAt <= trip.updatedAt) fs.rmSync(e.file, { force: true });
    }
  }

  async delete(id: string) {
    for (const e of this.filesOf(id)) fs.rmSync(e.file, { force: true });
  }
}

/**
 * The OneDrive folder on this PC: from Settings, else the folder the OneDrive app announces
 * (Windows sets %OneDrive%), else OneDrive under ~/Library/CloudStorage on macOS.
 */
export function oneDriveRoot(): string | undefined {
  const configured = readConfig().oneDriveFolder;
  if (configured) return fs.existsSync(configured) ? configured : undefined;
  for (const name of ["OneDriveConsumer", "OneDrive", "OneDriveCommercial"]) {
    const dir = process.env[name];
    if (dir && fs.existsSync(dir)) return dir;
  }
  const cloudStorage = path.join(os.homedir(), "Library", "CloudStorage");
  if (fs.existsSync(cloudStorage)) {
    const found = fs.readdirSync(cloudStorage).find((d) => d.startsWith("OneDrive"));
    if (found) return path.join(cloudStorage, found);
  }
  return undefined;
}

/** The TripDeck folder inside OneDrive, if OneDrive was found on this PC. */
export function oneDriveTripsFolder(): string | undefined {
  const root = oneDriveRoot();
  // Found while running, never part of the build: it must not trace the whole project for it.
  return root && path.join(/*turbopackIgnore: true*/ root, CLOUD_FOLDER);
}

/** fetch() with the provider's token, turning failures into HttpErrors. 404 is returned to the caller. */
export async function cloudFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const label = "Google Drive";
  const token = await accessToken("google");
  if (!token) throw new HttpError(401, `${label} is not connected.`);
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` }, cache: "no-store" });
  } catch {
    throw new HttpError(503, `${label} is unreachable – are you online?`, "cloudOffline");
  }
  if (!res.ok && res.status !== 404) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    const message = body.error?.message ?? `${label} error ${res.status}`;
    throw new HttpError(res.status === 401 || res.status === 403 ? 503 : 502, message);
  }
  return res;
}

/** Trips on the Google Drive connected in Settings; the hidden folder until the new permission is granted. */
export class GoogleDriveStore extends DriveStore {
  constructor(hidden = !hasScope("google", GOOGLE_DRIVE_FILE_SCOPE)) {
    super(cloudFetch, () => cloudAccount("google")?.email ?? "", hidden);
  }
}

/** The storage chosen in Settings, falling back to this PC when Google is not connected or OneDrive is missing. */
export function activeStorage(): StorageKind {
  const { storage } = readConfig();
  if (storage === "local") return "local";
  if (storage === "onedrive") return oneDriveTripsFolder() ? "onedrive" : "local";
  if (storage === "google") return cloudAccount("google") ? "google" : "local";
  // Before the choice existed, connecting Google meant storing trips there.
  return cloudAccount("google") ? "google" : "local";
}

export function storeFor(kind: StorageKind): TripStore {
  if (kind === "google") return new GoogleDriveStore();
  const oneDrive = kind === "onedrive" && oneDriveTripsFolder();
  if (oneDrive) return new FolderStore("onedrive", oneDrive, tripFileName);
  return new FolderStore("local", path.join(DATA_DIR, "trips"), (trip) => `${trip.id}.json`);
}

export function tripStore(): TripStore {
  return storeFor(activeStorage());
}

/** Copies trips that `to` does not have yet, or has in an older version. Returns how many were copied. */
export async function copyTrips(from: TripStore, to: TripStore): Promise<number> {
  const existing = new Map((await to.list()).map((t) => [t.id, t.updatedAt]));
  const missing = (await from.list()).filter((t) => {
    const theirs = existing.get(t.id);
    return !theirs || theirs < t.updatedAt;
  });
  let copied = 0;
  for (let i = 0; i < missing.length; i += DOWNLOADS) {
    const trips = await Promise.all(missing.slice(i, i + DOWNLOADS).map((t) => from.get(t.id)));
    // Saved one by one: two new files at once could each create the folder on Drive.
    for (const trip of trips) {
      if (!trip) continue;
      await to.put(trip);
      copied++;
    }
  }
  return copied;
}

/** After Google grants the visible-folder permission: move trips out of the hidden app folder. */
export async function migrateHiddenGoogleTrips() {
  if (!hasScope("google", GOOGLE_DRIVE_FILE_SCOPE)) return;
  await copyTrips(new GoogleDriveStore(true), new GoogleDriveStore(false));
}
