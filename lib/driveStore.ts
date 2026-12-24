import { mergeTrips } from "./merge";
import { assertTripId, CLOUD_FOLDER, tripFileName, tripJson, type TripStore } from "./tripFiles";
import { touch } from "./tripOps";
import type { Trip } from "./types";

const DRIVE = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_MIME = "application/vnd.google-apps.folder";

interface DriveFile {
  id: string;
  name: string;
  appProperties?: {
    tripId?: string;
    updatedAt?: string;
    name?: string;
    destination?: string;
    startDate?: string;
    days?: string;
    cards?: string;
    cover?: string;
  };
}

interface DriveListing {
  at: number;
  folder?: string;
  files: DriveFile[];
}

/**
 * How long a listing is trusted to find a trip's file. The browser lists trips every 15 s and then
 * reads or saves single trips; without this each of those would list the whole folder again.
 * Only file ids are taken from it: list() always asks Drive, and a trip missing here is looked up afresh.
 */
const DRIVE_LISTING_MS = 60_000;
const driveListings = new Map<string, DriveListing>();

/** Forgets the cached Drive listings: another account was connected, or a test uses a new fake Drive. */
export function forgetDriveListings() {
  driveListings.clear();
}

/**
 * Trips on Google Drive, one JSON file per trip, in a visible "TripDeck" folder in My Drive.
 * The drive.file permission only reaches files TripDeck created, never your other files.
 *
 * The PC (lib/server/tripStore.ts) and the phone app (mobile/src/drive.ts) both use it, each with its
 * own way of signing in, so they read and write the same files.
 *
 * `hidden` is the layout before the visible folder: `trip-<id>.json` in the hidden appDataFolder.
 * It is used until Google is reconnected with the new permission, and to migrate from.
 */
export class DriveStore implements TripStore {
  kind = "google" as const;
  location: string;

  /** The version of each trip this store read, to notice in put() that another device saved meanwhile. */
  private read = new Map<string, { revision?: string; trip: Trip }>();

  constructor(
    /** fetch() with the account's access token; throws on failures except 404. */
    private request: (url: string, init?: RequestInit) => Promise<Response>,
    /** Which account that is, so switching it never reuses the other's file ids. */
    private account: () => string,
    private hidden = false,
  ) {
    this.location = hidden ? "Google Drive (hidden app folder)" : `My Drive › ${CLOUD_FOLDER}`;
  }

  /** The TripDeck folder in My Drive, created on first use. Looked up each time in case it was moved or trashed. */
  private async folderId(): Promise<string> {
    const url = new URL(DRIVE);
    url.search = new URLSearchParams({
      q: `mimeType='${FOLDER_MIME}' and name='${CLOUD_FOLDER}' and trashed=false`,
      fields: "files(id)",
      orderBy: "createdTime",
      pageSize: "1",
    }).toString();
    const found = (await (await this.request(url.toString())).json()) as { files?: { id: string }[] };
    if (found.files?.[0]) return found.files[0].id;
    const res = await this.request(`${DRIVE}?fields=id`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: CLOUD_FOLDER, mimeType: FOLDER_MIME }),
    });
    return ((await res.json()) as { id: string }).id;
  }

  /** Per Google account and layout, so switching either never reuses the other's file ids. */
  private get listingKey() {
    return `${this.hidden ? "hidden" : "folder"}|${this.account()}`;
  }

  private recentListing(): DriveListing | undefined {
    const listing = driveListings.get(this.listingKey);
    return listing && Date.now() - listing.at < DRIVE_LISTING_MS ? listing : undefined;
  }

  /** Lists the trip files on Drive (the folder id is reused from a recent listing). */
  private async files(): Promise<DriveListing> {
    const folder = this.hidden ? undefined : (this.recentListing()?.folder ?? (await this.folderId()));
    const out: DriveFile[] = [];
    let pageToken: string | undefined;
    do {
      const url = new URL(DRIVE);
      url.search = new URLSearchParams({
        ...(folder ? { q: `'${folder}' in parents and trashed=false` } : { spaces: "appDataFolder" }),
        fields: "nextPageToken,files(id,name,appProperties)",
        pageSize: "1000",
        ...(pageToken ? { pageToken } : {}),
      }).toString();
      const data = (await (await this.request(url.toString())).json()) as { files?: DriveFile[]; nextPageToken?: string };
      out.push(...(data.files ?? []).filter((f) => (folder ? !!f.appProperties?.tripId : f.name.startsWith("trip-"))));
      pageToken = data.nextPageToken;
    } while (pageToken);
    const listing = { at: Date.now(), folder, files: out };
    driveListings.set(this.listingKey, listing);
    return listing;
  }

  /** The trip's file from a recent listing, or from a new one when it isn't there. */
  private async fileOf(id: string, fresh = false): Promise<{ folder?: string; file?: DriveFile }> {
    const recent = fresh ? undefined : this.recentListing();
    const cached = recent?.files.find((f) => DriveStore.tripId(f) === id);
    if (recent && cached) return { folder: recent.folder, file: cached };
    const { folder, files } = await this.files();
    return { folder, file: files.find((f) => DriveStore.tripId(f) === id) };
  }

  private static tripId = (f: DriveFile) => f.appProperties?.tripId ?? f.name.slice(5, -5);

  async list() {
    return (await this.files()).files.map((f) => ({
      id: DriveStore.tripId(f),
      name: f.appProperties?.name ?? "",
      updatedAt: f.appProperties?.updatedAt ?? "",
      destination: f.appProperties?.destination,
      startDate: f.appProperties?.startDate,
      days: f.appProperties?.days ? Number(f.appProperties.days) : undefined,
      cover: f.appProperties?.cover === "1",
      cards: f.appProperties?.cards ? Number(f.appProperties.cards) : undefined,
    }));
  }

  async get(id: string, fresh = false): Promise<Trip | undefined> {
    assertTripId(id);
    const { file } = await this.fileOf(id, fresh);
    if (!file) return undefined;
    // The revision first: if the file changes in between, put() only checks once more than needed.
    const head = await this.request(`${DRIVE}/${file.id}?fields=headRevisionId`);
    const res = head.ok ? await this.request(`${DRIVE}/${file.id}?alt=media`) : head;
    // Deleted on Drive since it was listed: look again.
    if (res.status === 404 && !fresh) return this.get(id, true);
    if (!res.ok) return undefined;
    const trip = (await res.json()) as Trip;
    this.read.set(id, { revision: ((await head.json()) as { headRevisionId?: string }).headRevisionId, trip });
    return trip;
  }

  async put(trip: Trip, fresh = false): Promise<void> {
    assertTripId(trip.id);
    const { folder, file: existing } = await this.fileOf(trip.id, fresh);
    const metadata = {
      name: folder ? tripFileName(trip) : `trip-${trip.id}.json`,
      mimeType: "application/json",
      // appProperties values are limited to ~124 bytes including the key.
      appProperties: {
        tripId: trip.id,
        updatedAt: trip.updatedAt,
        name: trip.name.slice(0, 80),
        destination: (trip.destination ?? "").slice(0, 80),
        // Drive merges appProperties: null removes the date of a trip whose dates were opened again.
        startDate: trip.startDate ?? null,
        days: String(trip.days.length),
        cover: trip.cover ? "1" : "0",
        cards: String(Object.keys(trip.items).length),
      },
      ...(existing ? {} : { parents: [folder ?? "appDataFolder"] }),
    };
    const params = "uploadType=multipart&fields=id,headRevisionId";
    const boundary = `tripdeck${Date.now()}`;
    const body = [
      `--${boundary}`,
      "Content-Type: application/json; charset=UTF-8",
      "",
      JSON.stringify(metadata),
      `--${boundary}`,
      "Content-Type: application/json",
      "",
      tripJson(trip),
      `--${boundary}--`,
    ].join("\r\n");
    const res = await this.request(existing ? `${UPLOAD}/${existing.id}?${params}` : `${UPLOAD}?${params}`, {
      method: existing ? "PATCH" : "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
    // The file was deleted on Drive since it was listed: list again, which creates a new one.
    if (res.status === 404 && !fresh) return this.put(trip, true);
    if (existing) existing.appProperties = { ...metadata.appProperties, startDate: trip.startDate };
    // A new file isn't in the listing yet; the next lookup lists again.
    else driveListings.delete(this.listingKey);
    if (!existing) return;

    const { headRevisionId: revision } = (await res.json()) as { headRevisionId?: string };
    const overwritten = await this.overwritten(existing.id, trip.id, revision);
    const before = this.read.get(trip.id)?.trip;
    this.read.set(trip.id, { revision, trip });
    if (before && overwritten) await this.put(touch(mergeTrips(before, trip, overwritten)));
  }

  /**
   * What another device saved between this store's get() and put(), and put() just replaced. Drive has no
   * "save only if unchanged", but it keeps a file's earlier versions: the one before ours should be the
   * one that was read. When it isn't, it is returned, to be merged in rather than lost.
   */
  private async overwritten(fileId: string, tripId: string, revision?: string): Promise<Trip | undefined> {
    const read = this.read.get(tripId);
    if (!read?.revision || !revision || read.revision === revision) return undefined;
    try {
      const url = `${DRIVE}/${fileId}/revisions`;
      const list = (await (await this.request(`${url}?fields=revisions(id)&pageSize=1000`)).json()) as { revisions?: { id: string }[] };
      const ids = (list.revisions ?? []).map((r) => r.id);
      const previous = ids[ids.indexOf(revision) - 1];
      if (!previous || previous === read.revision) return undefined;
      const res = await this.request(`${url}/${previous}?alt=media`);
      const trip = res.ok ? ((await res.json()) as Trip) : undefined;
      return trip && trip.updatedAt !== read.trip.updatedAt ? trip : undefined;
    } catch (err) {
      // The trip itself is saved; only this check could not be made.
      console.warn("Could not check the earlier versions on Drive:", err);
      return undefined;
    }
  }

  async delete(id: string) {
    assertTripId(id);
    const { file } = await this.fileOf(id);
    if (!file) return;
    await this.request(`${DRIVE}/${file.id}`, { method: "DELETE" });
    driveListings.delete(this.listingKey);
  }
}
