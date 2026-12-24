import { assertTripId, CLOUD_FOLDER } from "./tripFiles";
import { HttpError } from "./server/errors";

/**
 * Vouchers, tickets and QR codes kept with a card, as the files they came in. They live next to the
 * trips – in the same folder or on the same Google Drive – never inside a trip file.
 */
export interface VoucherInfo {
  id: string;
  tripId: string;
  /** The card, or `day:<id>` for a photo in the day's journal. */
  itemId: string;
  /** The file's name, with its extension. */
  name: string;
  type: string;
  addedAt: string;
  /** The Drive file id, when it is on Drive. */
  ref?: string;
}

export interface VoucherStore {
  list(tripId: string): Promise<VoucherInfo[]>;
  read(tripId: string, id: string): Promise<{ info: VoucherInfo; content: Blob } | undefined>;
  /** Returns the stored voucher, with its `ref` when the store has one. */
  put(info: VoucherInfo, content: Blob): Promise<VoucherInfo>;
  delete(tripId: string, id: string): Promise<void>;
  /** Everything kept for a trip that is being deleted. */
  deleteTrip(tripId: string): Promise<void>;
}

export const MAX_VOUCHER_BYTES = 25 * 1024 * 1024;

/** Pictures and PDFs by extension. No SVG: opened from TripDeck's address it could run scripts there. */
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
};

/** The type of a file that can be kept: the one it says, else – cloud apps often send none – by its name. */
export function voucherType(file: { name: string; type?: string }): string | undefined {
  const said = file.type?.split(";")[0].trim().toLowerCase();
  if (said && Object.values(TYPES).includes(said)) return said;
  return TYPES[/\.(\w+)$/.exec(file.name)?.[1].toLowerCase() ?? ""];
}

export const extensionOf = (type: string) => Object.keys(TYPES).find((ext) => TYPES[ext] === type) ?? "bin";

const ID = /^[\w-]{1,64}$/;
const ITEM_ID = /^[\w:-]{1,80}$/;

export function assertVoucherId(id: string) {
  if (!ID.test(id)) throw new HttpError(400, "Invalid voucher id.");
}

export function assertVoucher(info: VoucherInfo) {
  assertTripId(info.tripId);
  assertVoucherId(info.id);
  if (!ITEM_ID.test(info.itemId)) throw new HttpError(400, "Invalid card id.");
  if (!Object.values(TYPES).includes(info.type)) throw new HttpError(415, "Only pictures and PDFs can be added.", "fileType");
}

const DRIVE = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const FOLDER = "Vouchers";
/** Drive takes metadata and content in one request up to 5 MB; bigger files go in two steps. */
const MULTIPART_MAX = 4.5 * 1024 * 1024;

interface DriveVoucher {
  id: string;
  name: string;
  mimeType: string;
  appProperties?: { voucher?: string; voucherTrip?: string; voucherItem?: string; addedAt?: string };
}

/**
 * Vouchers on Google Drive, in My Drive › TripDeck › Vouchers. The PC and the phone app both use it, each
 * with its own way of signing in. Their properties never include `tripId`, which marks a trip's own file.
 */
export class DriveVouchers implements VoucherStore {
  constructor(private request: (url: string, init?: RequestInit) => Promise<Response>) {}

  private async query(q: string, fields: string): Promise<DriveVoucher[]> {
    const out: DriveVoucher[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        q,
        fields: `nextPageToken,files(${fields})`,
        orderBy: "createdTime",
        pageSize: "1000",
        ...(pageToken ? { pageToken } : {}),
      });
      const data = (await (await this.request(`${DRIVE}?${params}`)).json()) as { files?: DriveVoucher[]; nextPageToken?: string };
      out.push(...(data.files ?? []));
      pageToken = data.nextPageToken;
    } while (pageToken);
    return out;
  }

  private async folder(name: string, parent?: string): Promise<string> {
    const inside = parent ? ` and '${parent}' in parents` : "";
    const [found] = await this.query(`mimeType='${FOLDER_MIME}' and name='${name}' and trashed=false${inside}`, "id");
    if (found) return found.id;
    const res = await this.request(`${DRIVE}?fields=id`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
    });
    return ((await res.json()) as { id: string }).id;
  }

  async list(tripId: string): Promise<VoucherInfo[]> {
    assertTripId(tripId);
    const files = await this.query(
      `appProperties has { key='voucherTrip' and value='${tripId}' } and trashed=false`,
      "id,name,mimeType,appProperties",
    );
    const out = new Map<string, VoucherInfo>();
    for (const f of files) {
      const p = f.appProperties;
      if (!p?.voucher || !p.voucherItem || out.has(p.voucher)) continue;
      out.set(p.voucher, { id: p.voucher, tripId, itemId: p.voucherItem, name: f.name, type: f.mimeType, addedAt: p.addedAt ?? "", ref: f.id });
    }
    return [...out.values()];
  }

  async read(tripId: string, id: string) {
    const info = (await this.list(tripId)).find((v) => v.id === id);
    if (!info) return undefined;
    const content = await this.download(info);
    return content && { info, content };
  }

  /** The file of a voucher from list(); undefined when it was deleted since. */
  async download(info: VoucherInfo): Promise<Blob | undefined> {
    const res = await this.request(`${DRIVE}/${info.ref}?alt=media`);
    return res.ok ? new Blob([await res.arrayBuffer()], { type: info.type }) : undefined;
  }

  /** Whether the file is really deleted: a listing can miss one that was only just added. */
  async isGone(ref: string): Promise<boolean> {
    const res = await this.request(`${DRIVE}/${ref}?fields=trashed`);
    return res.status === 404 || !!((await res.json()) as { trashed?: boolean }).trashed;
  }

  async put(info: VoucherInfo, content: Blob): Promise<VoucherInfo> {
    assertVoucher(info);
    const metadata = JSON.stringify({
      name: info.name,
      mimeType: info.type,
      appProperties: { voucher: info.id, voucherTrip: info.tripId, voucherItem: info.itemId, addedAt: info.addedAt },
      parents: [await this.folder(FOLDER, await this.folder(CLOUD_FOLDER))],
    });
    let res: Response;
    if (content.size <= MULTIPART_MAX) {
      const boundary = `tripdeck${Date.now()}`;
      res = await this.request(`${UPLOAD}?uploadType=multipart&fields=id`, {
        method: "POST",
        headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
        body: new Blob([
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${info.type}\r\n\r\n`,
          content,
          `\r\n--${boundary}--`,
        ]),
      });
    } else {
      const start = await this.request(`${UPLOAD}?uploadType=resumable&fields=id`, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": info.type },
        body: metadata,
      });
      const session = start.headers.get("location");
      if (!session) throw new HttpError(502, "Google Drive did not accept the file.");
      res = await this.request(session, { method: "PUT", headers: { "Content-Type": info.type }, body: content });
    }
    return { ...info, ref: ((await res.json()) as { id: string }).id };
  }

  async delete(tripId: string, id: string) {
    const info = (await this.list(tripId)).find((v) => v.id === id);
    if (info?.ref) await this.deleteFile(info.ref);
  }

  async deleteFile(ref: string) {
    await this.request(`${DRIVE}/${ref}`, { method: "DELETE" });
  }

  async deleteTrip(tripId: string) {
    for (const v of await this.list(tripId)) if (v.ref) await this.deleteFile(v.ref);
  }
}

/** A voucher as the phone keeps it: where it was uploaded, if it was. */
export interface LocalVoucher {
  id: string;
  ref?: string;
  /** The Google account `ref` belongs to. */
  account?: string;
}

/**
 * What the phone does to match a trip's vouchers with Drive. A voucher uploaded before but missing there
 * now was perhaps deleted on another device: `check` it by its id before removing it here.
 */
export function planVoucherSync<L extends LocalVoucher>(local: L[], remote: VoucherInfo[], removed: ReadonlySet<string>, account: string) {
  const here = new Set(local.map((v) => v.id));
  const there = new Map(remote.map((v) => [v.id, v]));
  const uploaded = (v: L) => !!v.ref && v.account === account;
  return {
    deleteThere: remote.filter((v) => removed.has(v.id)),
    download: remote.filter((v) => !here.has(v.id) && !removed.has(v.id)),
    upload: local.filter((v) => !there.has(v.id) && !uploaded(v)),
    check: local.filter((v) => !there.has(v.id) && uploaded(v)),
    /** Uploaded, but the phone did not get to note it (the app was closed meanwhile). */
    note: local.flatMap((v) => (there.has(v.id) && !uploaded(v) ? [{ local: v, ref: there.get(v.id)!.ref! }] : [])),
  };
}
