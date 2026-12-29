import { translator, type Lang } from "./i18n";
import { dayFor, isSplitDay, whoText } from "./participants";
import { formatDuration } from "./time";
import type { DayTimeline, Issue } from "./timeline";
import type { Item, Trip } from "./types";

/**
 * Conservative pre-flight surface intervals following DAN's published guidance:
 * at least 12 h after a single no-decompression dive, at least 18 h after multiple dives
 * per day or multiple days of diving. Not a substitute for your dive computer or training.
 */
export const NO_FLY_SINGLE_H = 12;
export const NO_FLY_REPETITIVE_H = 18;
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

  const divesPerDay = timelines.map((tl) =>
    tl.entries.reduce((n, e) => {
      const item = trip.items[e.itemId];
      return item?.type === "dive" ? n + Math.max(1, item.dive?.dives ?? 1) : n;
    }, 0),
  );

  const windows: DiveWindow[] = [];
  let streak = 0;
  timelines.forEach((tl, d) => {
    streak = divesPerDay[d] > 0 ? streak + 1 : 0;
    let streakFlagged = false;
    for (const e of tl.entries) {
      const item = trip.items[e.itemId];
      if (item?.type !== "dive") continue;
      const repetitive = divesPerDay[d] >= 2 || (d > 0 && divesPerDay[d - 1] > 0);
      windows.push({
        itemId: item.id,
        dayIndex: d,
        end: d * 1440 + e.end,
        noFlyH: repetitive ? NO_FLY_REPETITIVE_H : NO_FLY_SINGLE_H,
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
