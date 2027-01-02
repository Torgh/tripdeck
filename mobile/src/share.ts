import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share, type ShareOptions } from "@capacitor/share";
import { fileToBase64 } from "@/lib/api";
import { download, fileBase, saveFilesWith } from "@/lib/download";
import { phoneFile } from "@/lib/roundTrip";
import type { Trip } from "@/lib/types";
import { copiesOf, markSent } from "./storage";

const FOLDER = "shared";
/** A file goes to Android as text, in pieces: a backup with many photos would not fit in memory at once. */
const PIECE = 3 * 1024 * 1024;

/**
 * Hands a file to Android's share sheet (Drive, OneDrive, Gmail, Quick Share…). False when the user
 * closed the sheet without choosing anything.
 */
export async function shareFile(blob: Blob, fileName: string): Promise<boolean> {
  // Only the last file is kept: the app it went to has read it by the time another is shared.
  await Filesystem.rmdir({ path: FOLDER, directory: Directory.Cache, recursive: true }).catch(() => undefined);
  const target = { path: `${FOLDER}/${fileName}`, directory: Directory.Cache };
  const { uri } = await Filesystem.writeFile({ ...target, data: await fileToBase64(blob.slice(0, PIECE)), recursive: true });
  for (let at = PIECE; at < blob.size; at += PIECE) await Filesystem.appendFile({ ...target, data: await fileToBase64(blob.slice(at, at + PIECE)) });
  return share({ files: [uri], dialogTitle: fileName });
}

async function share(options: ShareOptions): Promise<boolean> {
  try {
    await Share.share(options);
    return true;
  } catch (err) {
    if (/cancel/i.test((err as Error).message)) return false;
    throw err;
  }
}

/** Hands text to another app (Claude, a chat, notes). False when the user closed the sheet. */
export function shareText(text: string, title: string): Promise<boolean> {
  return share({ text, title, dialogTitle: title });
}

/** Calendar and read-only copy: the desktop's downloads become shared files. `onError` tells the user. */
export function shareDownloads(onError: () => void) {
  if (!Capacitor.isNativePlatform()) return;
  saveFilesWith((blob, name) => {
    shareFile(blob, name).catch((err) => {
      console.warn("Could not share the file:", err);
      onError();
    });
  });
}

/** Sends the trip's dives to DiveDeck's phone app, which takes them as its plan. */
export async function sendDives(trip: Trip): Promise<void> {
  const { divePlanFile } = await import("@/lib/diveDeckFile");
  const file = divePlanFile(trip);
  if (!file) return;
  const blob = new Blob([JSON.stringify(file)], { type: "application/json" });
  const name = `${fileBase(trip.name)}.dives.json`;
  if (!Capacitor.isNativePlatform()) download(blob, name);
  else await shareFile(blob, name);
}

/** Sends the trip to the PC as a file, which TripDeck there merges with its own copy. */
export async function sendTrip(trip: Trip): Promise<void> {
  const blob = new Blob([JSON.stringify(phoneFile(trip, copiesOf(trip.id)))], { type: "application/json" });
  const name = `${fileBase(trip.name)}.tripdeck.json`;
  // In a desktop browser (bun run dev:mobile) it is a plain download.
  if (!Capacitor.isNativePlatform()) download(blob, name);
  else if (!(await shareFile(blob, name))) return;
  markSent(trip);
}
