import { z } from "zod";
import { type DiveDeckPlan, diveDeckPlan, type DiveDeckTrip } from "./diveDeck";
import { thinProfile } from "./diveLog";
import type { DiveLogEntry, Trip } from "./types";

/**
 * DiveDeck's answer about a trip read into what TripDeck uses, wherever it comes from: its server on
 * this computer (server/diveDeck.ts), or a file its phone app shares with TripDeck's.
 */

/** Where DiveDeck listens unless told otherwise. */
export const DIVEDECK_URL = "http://localhost:3001";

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
export const tripSchema = z.object({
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

/** Drops the nulls: TripDeck leaves out what is not known. */
const known = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) as { [K in keyof T]: Exclude<T[K], null> };

/** The log's local "2027-01-26T09:12:00" as "09:12". */
const clock = (start: string | null | undefined) => start?.match(/[T ](\d{2}:\d{2})/)?.[1];

/** `profileOf`: a dive's profile, or undefined when it is here already or there is none. */
export async function readDiveDeckTrip(trip: z.infer<typeof tripSchema>, url: string, profileOf: (diveId: string) => Promise<[number, number][] | undefined>): Promise<DiveDeckTrip> {
  const perDay = new Map<string, number>();
  for (const { date } of trip.dives) if (date) perDay.set(date, (perDay.get(date) ?? 0) + 1);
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
                  const profile = await profileOf(d.id);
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
    url,
    dives,
    todos: trip.todos,
    ...(trip.bag ? { bag: trip.bag.map(known) } : {}),
    flights: trip.flights.map(known),
    wishes: trip.wishes.map(known),
    ...(trip.emergency ? { emergency: known(trip.emergency) } : {}),
  } as DiveDeckTrip;
}

const TRIP_FILE = "divedeck/trip";
const PLAN_FILE = "tripdeck/dive-plan";

const fileSchema = z.object({
  format: z.literal(TRIP_FILE),
  version: z.literal(1),
  id: z.string().min(1).max(100),
  name: z.string().max(300),
  trip: tripSchema,
  profiles: z.record(z.string(), z.array(z.tuple([z.number(), z.number()])).max(100_000)).default({}),
});

/** Whether a file is one DiveDeck's phone app shares: what it knows about a trip. */
export const isDiveDeckFile = (json: unknown): boolean => (json as { format?: unknown } | null)?.format === TRIP_FILE;

/** Reads that file; undefined when it is damaged or from a newer DiveDeck. */
export async function readDiveDeckFile(json: unknown): Promise<{ id: string; name: string; trip: DiveDeckTrip } | undefined> {
  const file = fileSchema.safeParse(json);
  if (!file.success || file.data.trip.own) return undefined;
  const { id, name, trip, profiles } = file.data;
  return { id, name, trip: await readDiveDeckTrip(trip, `${DIVEDECK_URL}/trips/${encodeURIComponent(id)}`, async (dive) => (Object.hasOwn(profiles, dive) ? thinProfile(profiles[dive]) : undefined)) };
}

/** The trip's dives for DiveDeck's phone app; undefined for a trip without any. */
export function divePlanFile(trip: Trip): { format: string; version: number; id: string; plan: DiveDeckPlan } | undefined {
  const plan = diveDeckPlan(trip);
  return plan && { format: PLAN_FILE, version: 1, id: trip.id, plan };
}
