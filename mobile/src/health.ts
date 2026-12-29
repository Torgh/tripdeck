import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";

/**
 * Medicines, allergies and whom to tell at home. Only on this phone, on purpose: in a file of its own,
 * apart from the trips, so no sync, export or question to Claude can pick it up. Android's cloud backup
 * and phone-to-phone copy leave the folder out too (res/xml/backup_rules.xml, data_extraction_rules.xml).
 */
export interface Health {
  relativeName?: string;
  relativePhone?: string;
  medical?: string;
}

/** The folder the backup rules name: change it in both. */
const PATH = "private/health.json";

export async function loadHealth(): Promise<Health> {
  try {
    const { data } = await Filesystem.readFile({ path: PATH, directory: Directory.Data, encoding: Encoding.UTF8 });
    return JSON.parse(String(data)) as Health;
  } catch (err) {
    // Nothing written yet. Any other failure must not look like an empty note, to be written over.
    const { code, message } = err as { code?: string; message?: string };
    if (code === "OS-PLUG-FILE-0008" || message === "File does not exist.") return {};
    throw err;
  }
}

export async function saveHealth(health: Health): Promise<void> {
  await Filesystem.writeFile({ path: PATH, directory: Directory.Data, encoding: Encoding.UTF8, recursive: true, data: JSON.stringify(health) });
}
