import { Capacitor, registerPlugin } from "@capacitor/core";

interface Taken {
  text?: string;
  title?: string;
  files?: { path: string; name: string; type?: string }[];
  skipped?: number;
}

/** What another app shared with TripDeck. */
export interface Shared {
  text: string;
  title: string;
  files: File[];
  /** Files that could not be read or were too big. */
  skipped: number;
}

/** ShareTargetPlugin.java. */
const ShareTarget = registerPlugin<{
  take(): Promise<Taken>;
  addListener(event: "shared", listener: () => void): Promise<{ remove: () => Promise<void> }>;
}>("ShareTarget");

async function take(): Promise<Shared | undefined> {
  const { text = "", title = "", files = [], skipped = 0 } = await ShareTarget.take();
  const read: File[] = [];
  let unreadable = skipped;
  for (const f of files) {
    const res = await fetch(Capacitor.convertFileSrc(f.path));
    if (res.ok) read.push(new File([await res.arrayBuffer()], f.name, { type: f.type ?? "" }));
    else unreadable++;
  }
  return text || title || read.length || unreadable ? { text, title, files: read, skipped: unreadable } : undefined;
}

/** Calls `onShared` for what started the app and for whatever is shared while it runs. */
export function onShare(onShared: (shared: Shared) => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => undefined;
  const receive = () =>
    void take()
      .then((shared) => shared && onShared(shared))
      .catch((err) => console.warn("Could not read what was shared:", err));
  receive();
  const handle = ShareTarget.addListener("shared", receive);
  return () => void handle.then((h) => h.remove());
}
