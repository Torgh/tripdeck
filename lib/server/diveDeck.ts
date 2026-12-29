import "server-only";
import { z } from "zod";
import type { DiveDeckPlan, DiveDeckTrip } from "../diveDeck";
import { readDiveDeckTrip, tripSchema } from "../diveDeckFile";
import { thinProfile } from "../diveLog";
import type { Lang } from "../i18n";
import { isLocalUrl } from "../types";
import { readConfig } from "./config";
import { HttpError } from "./errors";

const TIMEOUT_MS = 6000;

/**
 * The address to talk to, only ever this computer: whatever is in the settings, TripDeck's server must
 * not be made to call other machines. "http://localhost:3001/trips" → "http://localhost:3001".
 */
export function localOrigin(address: string): string | undefined {
  if (!/^http:\/\//i.test(address.trim()) || !isLocalUrl(address.trim())) return undefined;
  return new URL(address.trim()).origin;
}

/** DiveDeck's address, when the connection is switched on. */
export function diveDeckUrl(): string | undefined {
  const address = readConfig().diveDeckUrl;
  return address ? localOrigin(address) : undefined;
}

type Answer = { status: number; json: unknown };

async function ask(path: string, init: { method?: string; body?: unknown } = {}): Promise<Answer> {
  const base = diveDeckUrl();
  if (!base) throw new HttpError(409, "The connection with DiveDeck is switched off.");
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: init.method ?? "GET",
      // Never follows to another machine.
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body), headers: { "Content-Type": "application/json" } }),
    });
  } catch {
    throw new HttpError(503, `DiveDeck does not answer at ${base}.`, "diveDeckOff");
  }
  // Without the endpoint Next.js answers with a page.
  return { status: res.status, json: await res.json().catch(() => undefined) };
}

const diveSchema = z.object({ profile: z.array(z.object({ tMin: z.number(), depthM: z.number() })) });

async function profileOf(diveId: string): Promise<[number, number][] | undefined> {
  const { status, json } = await ask(`/api/dives/${encodeURIComponent(diveId)}`);
  const dive = status === 200 ? diveSchema.safeParse(json) : undefined;
  return dive?.success ? thinProfile(dive.data.profile.map((p) => [p.tMin, p.depthM])) : undefined;
}

/** DiveDeck's copy of the trip; undefined when it has none. `withProfile`: the dives whose profile is here already. */
export async function diveDeckTrip(tripId: string, withProfile: string[], lang: Lang = "en"): Promise<DiveDeckTrip | undefined> {
  const { status, json } = await ask(`/api/trips/${encodeURIComponent(tripId)}?lang=${lang}`);
  if (status === 404) return undefined;
  const parsed = tripSchema.safeParse(json);
  if (status !== 200 || !parsed.success) throw new HttpError(502, "DiveDeck answered with something TripDeck does not understand.", "diveDeckOld");
  const trip = parsed.data;
  // One made in DiveDeck that happens to have this id is not this trip.
  if (trip.own) return undefined;
  const have = new Set(withProfile);
  return readDiveDeckTrip(trip, `${diveDeckUrl()}/trips/${encodeURIComponent(tripId)}`, async (id) => (have.has(id) ? undefined : profileOf(id)));
}

/** Sends the trip's dive cards and flights. False: this DiveDeck is too old to take them. */
export async function sendPlan(tripId: string, plan: DiveDeckPlan): Promise<boolean> {
  const { status, json } = await ask(`/api/trips/${encodeURIComponent(tripId)}/plan`, { method: "PUT", body: plan });
  if (status === 200) return true;
  if ((status === 404 || status === 405) && !(json as { error?: string } | undefined)?.error) return false;
  throw new HttpError(502, (json as { error?: string } | undefined)?.error ?? "DiveDeck did not take the trip's dives.");
}

export async function sendTick(tripId: string, todo: { id: string; done: boolean }): Promise<void> {
  await ask(`/api/trips/${encodeURIComponent(tripId)}/todos`, { method: "PATCH", body: todo });
}

/** Ticks a piece of gear off DiveDeck's packing list, which knows it by its name. */
export async function sendPacked(tripId: string, gear: { name: string; done: boolean }): Promise<void> {
  await ask(`/api/trips/${encodeURIComponent(tripId)}/packed`, { method: "PUT", body: { key: `set:${gear.name}`, done: gear.done } });
}

/** Whether DiveDeck answers at the address in the settings. */
export async function diveDeckAnswers(): Promise<boolean> {
  try {
    const { status, json } = await ask("/api/trips");
    return status === 200 && Array.isArray((json as { trips?: unknown } | undefined)?.trips);
  } catch {
    return false;
  }
}
