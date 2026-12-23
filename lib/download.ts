let saveFile: ((blob: Blob, fileName: string) => void) | undefined;

/** The phone app can't download from a page: it hands files to Android's share sheet instead. */
export function saveFilesWith(save: (blob: Blob, fileName: string) => void) {
  saveFile = save;
}

/** Saves a file from the page: a backup, a calendar or a read-only copy of the trip. */
export function download(blob: Blob, fileName: string) {
  if (saveFile) return saveFile(blob, fileName);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  // Some browsers start the download only after the click returns.
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** "Thailand 2027" → "thailand-2027", for file names. */
export function fileBase(name: string): string {
  return name.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").toLowerCase() || "trip";
}
