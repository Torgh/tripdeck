import { Preferences } from "@capacitor/preferences";
import { useEffect } from "react";
import { create } from "zustand";
import { DriveVouchers, extensionOf, planVoucherSync, voucherType } from "@/lib/vouchers";
import { useStore } from "@/lib/store";
import { deleteLocal, saveAttachment, pagesOf, tripAttachments, type Attachment } from "./attachments";
import { driveFetch, useDrive } from "./drive";

/**
 * Vouchers on Google Drive too – only when switched on, as tickets then leave the phone. Added or
 * removed on either device, they are on both; the phone keeps its copy for when it is offline.
 */
interface VoucherSync {
  on: boolean;
  failed: boolean;
  /** Counts the changes sync made on this phone, for the screens to read the vouchers again. */
  version: number;
}
export const useVoucherSync = create<VoucherSync>()(() => ({ on: false, failed: false, version: 0 }));

const SETTING = "driveVouchers";
const REMOVED = "tripdeck.removedVouchers";
const drive = new DriveVouchers((url, init) => driveFetch(url, init));

export async function loadVoucherSync() {
  const { value } = await Preferences.get({ key: SETTING });
  useVoucherSync.setState({ on: value === "on" });
}

export async function setVoucherSync(on: boolean) {
  await Preferences.set({ key: SETTING, value: on ? "on" : "off" });
  useVoucherSync.setState({ on, failed: false });
  if (on) await syncVouchers(Object.keys(useStore.getState().trips));
}

/** Uploaded vouchers removed on this phone, until Drive knows: id → trip id. */
function removedHere(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(REMOVED) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}
const saveRemoved = (removed: Record<string, string>) => localStorage.setItem(REMOVED, JSON.stringify(removed));

/** Brought back from a backup: no longer to be deleted on Drive. */
export function forgetRemovedVouchers(ids: string[]) {
  const removed = removedHere();
  for (const id of ids) delete removed[id];
  saveRemoved(removed);
}

const current = async (a: Attachment) => (await tripAttachments(a.tripId)).find((x) => x.id === a.id);

/** Removes a voucher from the phone and, if it was uploaded, from Drive with the next sync. */
export async function removeAttachment(a: Attachment) {
  // `a` can be from before its upload finished.
  const ref = a.ref ?? (await current(a))?.ref;
  if (ref) saveRemoved({ ...removedHere(), [a.id]: a.tripId });
  await deleteLocal(a.id);
  void syncVouchers([a.tripId]);
}

const active = () => {
  const { email, signInAgain } = useDrive.getState();
  return useVoucherSync.getState().on && email && !signInAgain ? email : undefined;
};

let running: Promise<void> = Promise.resolve();
/** One sync at a time: two at once would upload the same voucher twice. */
export function syncVouchers(tripIds: string[]): Promise<void> {
  running = running.then(async () => {
    if (!active()) return;
    let failed = false;
    for (const id of tripIds) {
      try {
        await syncTrip(id);
      } catch (err) {
        console.warn("Could not sync the vouchers:", err);
        failed = true;
      }
    }
    useVoucherSync.setState({ failed });
  });
  return running;
}

async function syncTrip(tripId: string) {
  const account = active();
  if (!account) return;
  const [local, remote] = [await tripAttachments(tripId), await drive.list(tripId)];
  const removed = removedHere();
  const plan = planVoucherSync(local, remote, new Set(Object.keys(removed)), account);
  let changed = false;

  for (const v of plan.deleteThere) await drive.deleteFile(v.ref!);
  const left = removedHere();
  for (const [id, trip] of Object.entries(removed)) if (trip === tripId) delete left[id];
  saveRemoved(left);

  for (const { local: a, ref } of plan.note) {
    if (await current(a)) await saveAttachment({ ...a, ref, account });
    else await drive.deleteFile(ref);
    changed = true;
  }
  for (const a of plan.upload) {
    if (!(await current(a))) continue;
    for (const one of splitPages(a)) {
      const content = one.original ?? one.pages[0];
      const type = voucherType({ name: one.name, type: content.type }) ?? "image/png";
      const name = /\.\w{2,5}$/.test(one.name) ? one.name : `${one.name}.${extensionOf(type)}`;
      const { ref } = await drive.put({ id: one.id, tripId, itemId: one.itemId, name, type, addedAt: one.addedAt }, content);
      // Removed here while it was being uploaded: it must not come back.
      if (await current(a)) await saveAttachment({ ...one, ref, account });
      else if (ref) await drive.deleteFile(ref);
      // The screens learn that it is on Drive now.
      changed = true;
    }
    if (!a.original && a.pages.length > 1) {
      await deleteLocal(a.id);
      changed = true;
    }
  }
  for (const a of plan.check) {
    if (await drive.isGone(a.ref!)) {
      await deleteLocal(a.id);
      changed = true;
    }
  }
  for (const v of plan.download) {
    const content = await drive.download(v);
    if (!content) continue;
    try {
      const { pages, original } = await pagesOf(new File([content], v.name, { type: v.type }));
      await saveAttachment({ id: v.id, tripId, itemId: v.itemId, name: v.name, addedAt: v.addedAt, pages, original, ref: v.ref, account });
      changed = true;
    } catch (err) {
      // One unreadable file must not keep the others away.
      console.warn("Could not read a voucher from Drive:", err);
    }
  }
  if (changed) useVoucherSync.setState((s) => ({ version: s.version + 1 }));
}

/** PDFs added before their file was kept are only pictures of their pages: each goes as a voucher of its own. */
function splitPages(a: Attachment): Attachment[] {
  if (a.original || a.pages.length < 2) return [a];
  return a.pages.map((page, i) => ({ ...a, id: `${a.id}-${i + 1}`, name: `${a.name.replace(/\.pdf$/i, "")} ${i + 1}.png`, pages: [page] }));
}

/** Matches the open trip's vouchers with Drive, on opening it and on coming back to the app. */
export function useVoucherSyncFor(tripId: string) {
  const ready = useDrive((s) => !!s.email && !s.signInAgain);
  const on = useVoucherSync((s) => s.on) && ready;
  useEffect(() => {
    if (!on) return;
    const sync = () => void syncVouchers([tripId]);
    sync();
    document.addEventListener("resume", sync);
    window.addEventListener("online", sync);
    return () => {
      document.removeEventListener("resume", sync);
      window.removeEventListener("online", sync);
    };
  }, [on, tripId]);
}
