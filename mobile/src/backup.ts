import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import { backupName, makeBackup, type Backup, type RestoreStep } from "@/lib/backup";
import { download } from "@/lib/download";
import { useStore } from "@/lib/store";
import { pagesOf, saveAttachment, tripAttachments, type Attachment } from "./attachments";
import { shareFile } from "./share";
import { copiesOf, restoreTrip } from "./storage";
import { forgetRemovedVouchers, useVoucherSync } from "./voucherSync";

const LAST = "lastBackup";

export interface LastBackup {
  at: string;
  trips: number;
}

export async function lastBackup(): Promise<LastBackup | undefined> {
  const { value } = await Preferences.get({ key: LAST });
  return value ? (JSON.parse(value) as LastBackup) : undefined;
}

/** The vouchers, tickets and photos of every trip on this phone. */
export async function allAttachments(): Promise<Attachment[]> {
  const ids = Object.keys(useStore.getState().trips);
  return (await Promise.all(ids.map(tripAttachments))).flat();
}

/** Makes the backup and hands it to Android's share sheet. False when nothing was chosen there. */
export async function sendBackup(vouchers: Attachment[]): Promise<boolean> {
  const trips = Object.values(useStore.getState().trips);
  const now = new Date();
  const blob = await makeBackup(trips.map((trip) => ({ trip, copies: copiesOf(trip.id) })), vouchers, now);
  if (!Capacitor.isNativePlatform()) download(blob, backupName(now));
  else if (!(await shareFile(blob, backupName(now)))) return false;
  const last: LastBackup = { at: now.toISOString(), trips: trips.length };
  await Preferences.set({ key: LAST, value: JSON.stringify(last) });
  return true;
}

/** Does what `planRestore` said; returns how many vouchers could not be brought back. */
export async function restore(backup: Backup, steps: RestoreStep[]): Promise<number> {
  let failed = 0;
  for (const step of steps) {
    if (step.kind === "same") continue;
    restoreTrip(step);
    forgetRemovedVouchers(step.vouchers.map((v) => v.id));
    for (const { original, pages, ...voucher } of step.vouchers) {
      try {
        const files = (original ? [original] : (pages ?? [])).map((f) => backup.read(f));
        if (!files.length || files.some((f) => !f)) throw new Error("Not in the backup.");
        const [first] = files as Blob[];
        const content = original ? await pagesOf(new File([first], voucher.name, { type: first.type })) : { pages: files as Blob[] };
        await saveAttachment({ ...voucher, ...content });
      } catch (err) {
        // One unreadable file must not keep the others away.
        console.warn("Could not restore a voucher:", err);
        failed++;
      }
    }
  }
  // The screens read the vouchers again.
  useVoucherSync.setState((s) => ({ version: s.version + 1 }));
  return failed;
}
