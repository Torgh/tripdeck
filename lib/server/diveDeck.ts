import "server-only";
import { z } from "zod";
import type { DiveDeckPlan, DiveDeckTrip } from "../diveDeck";
import { thinProfile } from "../diveLog";
import type { Lang } from "../i18n";
import type { DiveLogEntry } from "../types";
import { isLocalUrl } from "../types";
import { readConfig } from "./config";
import { HttpError } from "./errors";

/** Where DiveDeck listens unless told otherwise. */
export const DIVEDECK_URL = "http://localhost:3001";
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

const text = z.string().max(20_000);
const loggedSchema = z.object({
  id: z.string(),
  start: z.string().nullish(),
  site: z.string().nullish(),
  maxDepthM: z.number().nullish(),
  durationMin: z.number().nullish(),
  deco: z.boolean().nullish(),
  life: z.array(text).nullish(),
});
const tripSchema = z.object({
  own: z.boolean().optional(),
  dives: z.array(
    z.object({
      itemId: z.string(),
      date: z.string().nullish(),
      startTime: z.string().nullish(),
      site: z.string().nullish(),
      maxDepthM: z.number().nullish(),
      gas: z.string().nullish(),
      dives: z.number().nullish(),
      verdict: z.object({ status: z.enum(["ready", "check"]), summary: text, savedAt: z.string() }).nullish(),
      check: z.object({ status: z.enum(["ready", "check"]).nullable(), reasons: z.array(text) }).nullish(),
      prep: z.object({ markdown: text, savedAt: z.string() }).nullish(),
      siteInfo: z.object({ lat: z.number().nullish(), lng: z.number().nullish() }).nullish(),
      logged: z.array(loggedSchema).default([]),
      loggedThatDay: z.array(loggedSchema).default([]),
    }),
  ),
  todos: z.array(z.object({ id: z.string(), text, done: z.boolean() })).default([]),
  bag: z.array(z.object({ id: z.string(), name: text, weightKg: z.number().nullish(), packed: z.boolean() })).optional(),
  flights: z.array(z.object({ date: z.string(), time: z.string().nullish() })).default([]),
  wishes: z
    .array(z.object({ cardId: z.string().regex(/^wish-[\w-]+$/), name: text, location: text.nullish(), lat: z.number().nullish(), lng: z.number().nullish(), maxDepthM: z.number().nullish(), notes: text.nullish() }))
    .default([]),
  emergency: z
    .object({
      chamber: z.string().nullish(),
      chamberPhone: z.string().nullish(),
      danPhone: z.string().nullish(),
      source: z.string().nullish(),
      savedAt: z.string(),
    })
    .nullish(),
});
const diveSchema = z.object({ profile: z.array(z.object({ tMin: z.number(), depthM: z.number() })) });

/** Drops the nulls: TripDeck leaves out what is not known. */
const known = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) as { [K in keyof T]: Exclude<T[K], null> };

/** The log's local "2027-01-26T09:12:00" as "09:12". */
const clock = (start: string | null | undefined) => start?.match(/[T ](\d{2}:\d{2})/)?.[1];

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
  const perDay = new Map<string, number>();
  for (const { date } of trip.dives) if (date) perDay.set(date, (perDay.get(date) ?? 0) + 1);
  const have = new Set(withProfile);
  const dives = await Promise.all(
    trip.dives.map(async ({ siteInfo, logged, loggedThatDay, verdict, check, prep, ...card }) => {
      // Not linked to a card yet, but there is only one it can be.
      const mine = logged.length ? logged : card.date && perDay.get(card.date) === 1 ? loggedThatDay : [];
      const log = await Promise.all(
        mine.flatMap((d) =>
          d.maxDepthM == null || d.durationMin == null
            ? []
            : [
                (async (): Promise<DiveLogEntry> => {
                  const profile = have.has(d.id) ? undefined : await profileOf(d.id);
                  return known({ id: d.id, start: clock(d.start), site: d.site, maxDepthM: d.maxDepthM!, durationMin: Math.round(d.durationMin!), deco: d.deco || undefined, life: d.life?.length ? d.life : undefined, profile }) as DiveLogEntry;
                })(),
              ],
        ),
      );
      return {
        ...known(card),
        ...(verdict ? { verdict } : {}),
        ...(check?.status ? { check: { status: check.status, reasons: check.reasons } } : {}),
        ...(prep ? { prep } : {}),
        ...(siteInfo?.lat != null && siteInfo.lng != null ? { at: { lat: siteInfo.lat, lng: siteInfo.lng } } : {}),
        logged: log,
      };
    }),
  );
  return {
    url: `${diveDeckUrl()}/trips/${encodeURIComponent(tripId)}`,
    dives,
    todos: trip.todos,
    ...(trip.bag ? { bag: trip.bag.map(known) } : {}),
    flights: trip.flights.map(known),
    wishes: trip.wishes.map(known),
    ...(trip.emergency ? { emergency: known(trip.emergency) } : {}),
  } as DiveDeckTrip;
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
