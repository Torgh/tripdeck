import fs from "node:fs";
import path from "node:path";
import type { StorageKind } from "../configStatus";
import { assertTripId, type TripStore } from "../tripFiles";
import { assertVoucher, assertVoucherId, DriveVouchers, extensionOf, type VoucherInfo, type VoucherStore } from "../vouchers";
import { GOOGLE_DRIVE_FILE_SCOPE, hasScope } from "./cloudAuth";
import { DATA_DIR, readJson, writeJson } from "./config";
import { HttpError } from "./errors";
import { activeStorage, cloudFetch, copyTrips, oneDriveTripsFolder } from "./tripStore";

/** Vouchers in a folder, one subfolder per trip: `<id>.pdf` with `<id>.json` saying whose it is. */
export class FolderVouchers implements VoucherStore {
  constructor(private dir: string) {}

  private folder(tripId: string) {
    assertTripId(tripId);
    return path.join(this.dir, tripId);
  }

  private info(tripId: string, id: string): VoucherInfo | undefined {
    assertVoucherId(id);
    const info = readJson<VoucherInfo>(path.join(this.folder(tripId), `${id}.json`));
    return info?.id === id && info.tripId === tripId ? info : undefined;
  }

  // The user's own files, known only while running: the build must not trace the whole project for them.
  private file = (info: VoucherInfo) => path.join(/*turbopackIgnore: true*/ this.folder(info.tripId), `${info.id}.${extensionOf(info.type)}`);

  async list(tripId: string) {
    const dir = this.folder(tripId);
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((name) => /^[\w-]+\.json$/.test(name))
      .map((name) => this.info(tripId, name.slice(0, -5)))
      .filter((v): v is VoucherInfo => !!v)
      .sort((a, b) => a.addedAt.localeCompare(b.addedAt));
  }

  async read(tripId: string, id: string) {
    const info = this.info(tripId, id);
    if (!info || !fs.existsSync(this.file(info))) return undefined;
    return { info, content: new Blob([fs.readFileSync(this.file(info))], { type: info.type }) };
  }

  async put({ ref: _ref, ...info }: VoucherInfo, content: Blob) {
    assertVoucher(info);
    fs.mkdirSync(this.folder(info.tripId), { recursive: true });
    fs.writeFileSync(this.file(info), Buffer.from(await content.arrayBuffer()));
    // Last, so a voucher that is listed always has its file.
    writeJson(path.join(this.folder(info.tripId), `${info.id}.json`), info);
    return info;
  }

  async delete(tripId: string, id: string) {
    const info = this.info(tripId, id);
    if (!info) return;
    fs.rmSync(path.join(this.folder(tripId), `${id}.json`), { force: true });
    fs.rmSync(this.file(info), { force: true });
  }

  async deleteTrip(tripId: string) {
    for (const v of await this.list(tripId)) await this.delete(tripId, v.id);
    const dir = this.folder(tripId);
    // Anything else somebody put there stays.
    if (fs.existsSync(dir) && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
  }
}

/** Vouchers live where the trips do. */
export function voucherStoreFor(kind: StorageKind): VoucherStore {
  if (kind === "google") {
    return new DriveVouchers((url, init) => {
      if (!hasScope("google", GOOGLE_DRIVE_FILE_SCOPE)) throw new HttpError(409, "Reconnect Google Drive in Settings to keep vouchers there.");
      return cloudFetch(url, init);
    });
  }
  const oneDrive = kind === "onedrive" && oneDriveTripsFolder();
  return new FolderVouchers(oneDrive ? path.join(oneDrive, "Vouchers") : path.join(DATA_DIR, "vouchers"));
}

export const voucherStore = () => voucherStoreFor(activeStorage());

/** Copies the trips to another storage, and the vouchers it does not have yet. Returns how many trips were copied. */
export async function copyTripsAndVouchers(from: TripStore, to: TripStore): Promise<number> {
  const copied = await copyTrips(from, to);
  if (from.kind === to.kind) return copied;
  const [source, target] = [voucherStoreFor(from.kind), voucherStoreFor(to.kind)];
  for (const { id } of await from.list()) {
    try {
      const there = new Set((await target.list(id)).map((v) => v.id));
      for (const v of await source.list(id)) {
        const voucher = there.has(v.id) ? undefined : await source.read(id, v.id);
        if (voucher) await target.put(voucher.info, voucher.content);
      }
    } catch (err) {
      // The trips are there; the vouchers stay where they were too, so nothing is lost.
      console.warn("Could not copy a trip's vouchers:", err);
    }
  }
  return copied;
}
