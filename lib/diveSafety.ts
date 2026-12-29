import { translator, type Lang } from "./i18n";
import { actualEnd } from "./diveLog";
import { dayFor, isSplitDay, whoText } from "./participants";
import { formatDuration } from "./time";
import type { DayTimeline, Issue } from "./timeline";
import type { Item, Trip } from "./types";

/**
 * Conservative pre-flight surface intervals following DAN's published guidance:
 * at least 12 h after a single no-decompression dive, at least 18 h after multiple dives
 * per day or multiple days of diving, and 24 h after a decompression dive. Not a substitute for your dive computer or training.
 */
export const NO_FLY_SINGLE_H = 12;
export const NO_FLY_REPETITIVE_H = 18;
export const NO_FLY_DECO_H = 24;
/** Elevation above which going up after diving is treated like flying. */
export const ALTITUDE_THRESHOLD_M = 300;
/** A streak of this many dive days in a row triggers a rest-day hint. */
export const REST_DAY_STREAK = 4;

interface DiveWindow {
  itemId: string;
  dayIndex: number;
  /** Absolute minutes since trip start. */
  end: number;
  noFlyH: number;
}

function isFlight(item: Item): boolean {
  return item.type === "transport" && item.transport?.kind === "flight";
}

/** When a card's diving ends, minutes from its day's midnight: as it was once it is known, else as planned. */
const endOf = (item: Item, planned: number): number => actualEnd(item.dive) ?? planned;

export interface FlyFrom {
  /** Days from the trip's first day, and minutes from that day's midnight. */
  dayIndex: number;
  min: number;
  /** Hours to wait after the dive. */
  hours: number;
  /** Counted from when the dive really ended, not from the plan. */
  actual: boolean;
}

/** When one may fly again after this card's dives, unless there is more diving later. */
export function flyFrom(trip: Trip, timelines: DayTimeline[], itemId: string): FlyFrom | undefined {
  const item = trip.items[itemId];
  if (item?.type !== "dive") return undefined;
  const dayIndex = timelines.findIndex((tl) => tl.entries.some((e) => e.itemId === itemId));
  const entry = timelines[dayIndex]?.entries.find((e) => e.itemId === itemId);
  if (!entry) return undefined;
  // The person who dives most has to wait longest.
  const people: (string | undefined)[] = timelines.some(isSplitDay) ? (entry.who ?? Object.keys(trip.travellers ?? {})) : [undefined];
  const hours = Math.max(
    ...people.map((p) => {
      const [before, that] = [dayIndex - 1, dayIndex].map((d) => (timelines[d] ? dayFor(timelines[d], p) : undefined));
      return hoursToWait(trip, that, before);
    }),
  );
  const at = endOf(item, entry.end) + hours * 60;
  return { dayIndex: dayIndex + Math.floor(at / 1440), min: at % 1440, hours, actual: actualEnd(item.dive) !== undefined };
}

/** Whether a flight leaves within two days of the card's dives: then when one may fly is worth saying ahead. */
export function flightSoon(trip: Trip, timelines: DayTimeline[], itemId: string): boolean {
  const day = timelines.findIndex((tl) => tl.entries.some((e) => e.itemId === itemId));
  if (day < 0) return false;
  return timelines.slice(day, day + 3).some((tl, n) => {
    const from = n ? 0 : tl.entries.findIndex((e) => e.itemId === itemId) + 1;
    return tl.entries.slice(from).some((e) => trip.items[e.itemId] && isFlight(trip.items[e.itemId]));
  });
}

/** Whether a dive logged that day had decompression stops; a plan doesn't say. */
const decoOn = (trip: Trip, tl: DayTimeline | undefined): boolean => !!tl?.entries.some((e) => trip.items[e.itemId]?.dive?.log?.some((d) => d.deco));

/** Hours before flying after a day's diving, given the day before it. */
function hoursToWait(trip: Trip, day: DayTimeline | undefined, before: DayTimeline | undefined): number {
  if (decoOn(trip, day) || decoOn(trip, before)) return NO_FLY_DECO_H;
  return (day && divesOn(trip, day) >= 2) || (before && divesOn(trip, before) > 0) ? NO_FLY_REPETITIVE_H : NO_FLY_SINGLE_H;
}

/** How many dives a day has: as logged once there are any, else as planned. */
function divesOn(trip: Trip, tl: DayTimeline): number {
  return tl.entries.reduce((n, e) => {
    const item = trip.items[e.itemId];
    return item?.type === "dive" ? n + Math.max(1, item.dive?.log?.length || item.dive?.dives || 1) : n;
  }, 0);
}

/**
 * No-fly, altitude and rest-day notes, by card. On a trip where the group splits up they are worked out
 * for each traveller: only somebody who dived has to wait before flying.
 */
export function computeDiveWarnings(trip: Trip, timelines: DayTimeline[], lang: Lang = "en"): Map<string, Issue[]> {
  if (!timelines.some(isSplitDay)) return warningsFor(trip, timelines, lang);
  const found = new Map<string, Map<string, { issue: Issue; who: string[] }>>();
  for (const person of Object.keys(trip.travellers ?? {})) {
    const own = timelines.map((tl) => dayFor(tl, person));
    for (const [id, issues] of warningsFor(trip, own, lang)) {
      const byMessage = found.get(id) ?? new Map<string, { issue: Issue; who: string[] }>();
      found.set(id, byMessage);
      for (const issue of issues) {
        const same = byMessage.get(issue.message);
        if (same) same.who.push(person);
        else byMessage.set(issue.message, { issue, who: [person] });
      }
    }
  }
  const goes = new Map(timelines.flatMap((tl) => tl.entries.map((e) => [e.itemId, e.who?.length ?? Object.keys(trip.travellers ?? {}).length] as const)));
  return new Map(
    [...found].map(([id, byMessage]) => [
      id,
      // Named when it does not concern everybody who goes.
      [...byMessage.values()].map(({ issue, who }) =>
        who.length === goes.get(id) ? issue : { ...issue, message: `${whoText(trip, who)}: ${issue.message}` },
      ),
    ]),
  );
}

function warningsFor(trip: Trip, timelines: DayTimeline[], lang: Lang): Map<string, Issue[]> {
  const t = translator(lang);
  const out = new Map<string, Issue[]>();
  const add = (id: string, issue: Issue) => {
    const list = out.get(id) ?? [];
    if (!list.some((i) => i.message === issue.message)) list.push(issue);
    out.set(id, list);
  };

  const divesPerDay = timelines.map((tl) => divesOn(trip, tl));

  const windows: DiveWindow[] = [];
  let streak = 0;
  timelines.forEach((tl, d) => {
    streak = divesPerDay[d] > 0 ? streak + 1 : 0;
    let streakFlagged = false;
    for (const e of tl.entries) {
      const item = trip.items[e.itemId];
      if (item?.type !== "dive") continue;
      windows.push({
        itemId: item.id,
        dayIndex: d,
        end: d * 1440 + endOf(item, e.end),
        noFlyH: hoursToWait(trip, tl, timelines[d - 1]),
      });
      if ((item.location?.elevationM ?? 0) >= ALTITUDE_THRESHOLD_M) {
        add(item.id, {
          level: "info",
          message: t("dive.altitude", { m: Math.round(item.location!.elevationM!) }),
        });
      }
      if (streak >= REST_DAY_STREAK && !streakFlagged) {
        add(item.id, { level: "info", message: t("dive.restDay", { n: streak }) });
        streakFlagged = true;
      }
    }
  });

  if (!windows.length) return out;

  /** The most recent dive that ended before `at` and whose no-fly window still covers it. */
  const blockingDive = (at: number) => {
    let found: DiveWindow | undefined;
    for (const w of windows) {
      if (w.end <= at && at - w.end < w.noFlyH * 60 && (!found || w.end > found.end)) found = w;
    }
    return found;
  };

  timelines.forEach((tl, d) => {
    for (const e of tl.entries) {
      const item = trip.items[e.itemId];
      if (!item) continue;
      const startAbs = d * 1440 + e.start;
      const flightLeg = e.fromId != null && trip.legs[`${e.fromId}>${e.itemId}`]?.mode === "FLIGHT";

      if (isFlight(item) || flightLeg) {
        const departAbs = flightLeg ? startAbs - (e.legMin ?? 0) : startAbs;
        const w = blockingDive(departAbs);
        if (w) {
          const gap = formatDuration(departAbs - w.end, lang);
          add(item.id, {
            level: "warn",
            message: t("dive.flightAfter", { gap, h: w.noFlyH }),
          });
          add(w.itemId, { level: "warn", message: t("dive.flightDeparts", { gap, h: w.noFlyH }) });
        }
      } else if (item.type !== "dive" && (item.location?.elevationM ?? 0) >= ALTITUDE_THRESHOLD_M) {
        const w = blockingDive(startAbs);
        if (w) {
          add(item.id, {
            level: "warn",
            message: t("dive.altitudeAfter", {
              m: Math.round(item.location!.elevationM!),
              gap: formatDuration(startAbs - w.end, lang),
              h: w.noFlyH,
            }),
          });
        }
      }
    }
  });

  return out;
}
