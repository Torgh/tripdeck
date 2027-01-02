import { registerPlugin } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import { useEffect } from "react";
import { create } from "zustand";
import { DriveStore, forgetDriveListings } from "@/lib/driveStore";
import { importOnPhone } from "@/lib/roundTrip";
import { HttpError } from "@/lib/server/errors";
import { forgetStorage, syncNow, syncWith, useServerSync, useSyncState } from "@/lib/sync";
import { copiesOf } from "./storage";
import { DriveVouchers } from "@/lib/vouchers";

/** mobile/android/…/GoogleAuthPlugin.java */
interface GoogleAuth {
  authorize(options: { interactive: boolean; email?: string }): Promise<{ accessToken: string }>;
  clearToken(options: { accessToken: string }): Promise<void>;
}
const GoogleAuth = registerPlugin<GoogleAuth>("GoogleAuth");

/** Why connecting failed; "cancelled" needs no message. */
export type ConnectError = "cancelled" | "offline" | "notRegistered" | "noAccess" | "failed";
const REASON: Record<string, ConnectError> = {
  CANCELLED: "cancelled",
  OFFLINE: "offline",
  NOT_REGISTERED: "notRegistered",
  NO_ACCESS: "noAccess",
};

interface DriveState {
  /** The connected Google account; undefined when trips stay on this phone only. */
  email?: string;
  /** Google wants the user to sign in or agree again. */
  signInAgain: boolean;
}
export const useDrive = create<DriveState>()(() => ({ signInAgain: false }));

/** The sync needs the user: to sign in again, or to see what went wrong. */
export function useDriveAttention(): boolean {
  const { email, signInAgain } = useDrive();
  const failed = useSyncState((s) => s.state.status === "error");
  return signInAgain || (!!email && failed);
}

const ACCOUNT = "driveAccount";
/** Google's tokens last an hour; asking Play services again sooner costs nothing over the network. */
const TOKEN_MS = 5 * 60_000;
let token: { value: string; at: number } | undefined;

async function accessToken(email?: string, interactive = false): Promise<string> {
  // For trying the sync in a desktop browser (bun run dev:mobile); not in the built app.
  const dev = import.meta.env.DEV && localStorage.getItem("tripdeck.devDriveToken");
  if (dev) return dev;
  if (!interactive && token && Date.now() - token.at < TOKEN_MS) return token.value;
  const { accessToken: value } = await GoogleAuth.authorize({ interactive, email });
  token = { value, at: Date.now() };
  return value;
}

/** fetch() for Google Drive, with failures as HttpErrors; 404 is returned to the caller. */
export async function driveFetch(url: string, init: RequestInit = {}, retry = true): Promise<Response> {
  let bearer: string;
  try {
    bearer = await accessToken(useDrive.getState().email);
  } catch (err) {
    const { code, message } = err as { code?: string; message: string };
    if (code === "NEEDS_CONSENT") useDrive.setState({ signInAgain: true });
    throw new HttpError(code === "OFFLINE" ? 503 : 401, message);
  }
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${bearer}` }, cache: "no-store" });
  } catch {
    throw new HttpError(503, "Google Drive is unreachable – are you online?", "offline");
  }
  if (res.status === 401 && retry) {
    token = undefined;
    await GoogleAuth.clearToken({ accessToken: bearer }).catch(() => undefined);
    return driveFetch(url, init, false);
  }
  if (!res.ok && res.status !== 404) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new HttpError(res.status, body.error?.message ?? `Google Drive error ${res.status}`);
  }
  return res;
}

const newStore = () => new DriveStore((url, init) => driveFetch(url, init), () => useDrive.getState().email ?? "");

/** The same files as TripDeck on the PC keeps in My Drive › TripDeck, with the same rules for merging. */
syncWith({
  list: async () => ({ storage: "google", email: useDrive.getState().email, trips: await newStore().list() }),
  async get(id) {
    const trip = await newStore().get(id);
    if (!trip) throw new HttpError(404, "Trip not found.");
    return trip;
  },
  async put(trip, base) {
    // One store for both steps: it notices when another device saves in between (DriveStore.put).
    const store = newStore();
    const current = await store.get(trip.id);
    if (current && base && current.updatedAt !== base) return { current };
    await store.put(trip);
    return {};
  },
  async delete(id) {
    await newStore().delete(id);
    // Also those only the PC added. The trip is gone; what could not follow it is only left over.
    await new DriveVouchers((url, init) => driveFetch(url, init)).deleteTrip(id).catch((err) => console.warn("Could not delete the vouchers:", err));
  },
  // A trip imported from a file earlier: changes made here and on the PC since are both kept.
  join: (here, there) => importOnPhone(there, here, copiesOf(here.id)),
});

/** The account connected before; call before the first render. */
export async function loadDrive(): Promise<void> {
  const { value } = await Preferences.get({ key: ACCOUNT });
  if (value) useDrive.setState({ email: value });
}

/** Asks for a Google account (or, for the connected one, to sign in again) and starts syncing. */
export async function connectDrive(): Promise<ConnectError | undefined> {
  try {
    const bearer = await accessToken(useDrive.getState().email, true);
    const res = await fetch("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)", {
      headers: { Authorization: `Bearer ${bearer}` },
    });
    if (!res.ok) {
      console.warn("Drive refused:", res.status, await res.text());
      return "failed";
    }
    const { user } = (await res.json()) as { user: { emailAddress: string } };
    await Preferences.set({ key: ACCOUNT, value: user.emailAddress });
    useDrive.setState({ email: user.emailAddress, signInAgain: false });
    void syncNow();
    return undefined;
  } catch (err) {
    console.warn("Could not connect Google Drive:", err);
    if (err instanceof TypeError) return "offline";
    return REASON[(err as { code?: string }).code ?? ""] ?? "failed";
  }
}

/**
 * Signs in afresh when the sync is stuck: the token and what was read from Drive are dropped, the
 * account and the trips stay. Google asks for consent only if it no longer has it.
 */
export async function reconnectDrive(): Promise<ConnectError | undefined> {
  const old = token?.value ?? (await accessToken(useDrive.getState().email).catch(() => undefined));
  if (old) await GoogleAuth.clearToken({ accessToken: old }).catch(() => undefined);
  token = undefined;
  forgetDriveListings();
  return connectDrive();
}

/** Stops syncing. The trips stay on the phone and on Drive; the PC stays connected. */
export async function disconnectDrive(): Promise<void> {
  await Preferences.remove({ key: ACCOUNT });
  useDrive.setState({ email: undefined, signInAgain: false });
  if (token) await GoogleAuth.clearToken({ accessToken: token.value }).catch(() => undefined);
  token = undefined;
  forgetDriveListings();
  forgetStorage();
}

const POLL_MS = 30_000;

/** Syncs while the app is on the screen, and shortly after each change. */
export function useDriveSync(loaded: boolean) {
  const on = useDrive((s) => !!s.email && !s.signInAgain) && loaded;
  useServerSync(on, POLL_MS);
  // Android does not always tell the page that it is back on the screen.
  useEffect(() => {
    if (!on) return;
    const resume = () => void syncNow();
    document.addEventListener("resume", resume);
    return () => document.removeEventListener("resume", resume);
  }, [on]);
}
