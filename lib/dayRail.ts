import { translator, type Lang } from "./i18n";
import { firstDayAhead } from "./itinerary";
import { formatDuration } from "./time";
import type { DayTimeline, Issue } from "./timeline";
import type { Item, Trip } from "./types";

/** A warning on a card of a day: late for a fixed time, closed that day, a dive or clock problem. */
export interface DayWarning {
  item: Item;
  dayIndex: number;
  message: string;
}

/**
 * Every warning on the trip's days, in trip order: the timeline's own (opening hours, fixed times) and
 * the extra ones (dives, clocks) by card. Info notes and days that are over are left out.
 */
export function dayWarnings(trip: Trip, timelines: DayTimeline[], extra: Map<string, Issue[]>, now: Date = new Date()): DayWarning[] {
  const out: DayWarning[] = [];
  const ahead = firstDayAhead(trip, now);
  trip.days.forEach((day, dayIndex) => {
    if (dayIndex < ahead) return;
    const entries = new Map(timelines[dayIndex]?.entries.map((e) => [e.itemId, e]));
    for (const id of day.itemIds) {
      const item = trip.items[id];
      if (!item) continue;
      for (const issue of [...(entries.get(id)?.issues ?? []), ...(extra.get(id) ?? [])]) {
        if (issue.level === "warn") out.push({ item, dayIndex, message: issue.message });
      }
    }
  });
  return out;
}

/**
 * One line about a day for the list of days: its label or its first places, how many cards and the
 * time on the road – "Valletta old town · St John's · 3 cards · 1 h 9 min".
 */
export function daySummary(trip: Trip, dayIndex: number, timeline: DayTimeline | undefined, lang: Lang): string {
  const t = translator(lang);
  const day = trip.days[dayIndex];
  if (!day) return "";
  const items = day.itemIds.map((id) => trip.items[id]).filter((i): i is Item => !!i);
  if (!items.length) return t("board.railEmpty");
  const sights = items.filter((i) => i.type !== "stay" && i.type !== "rental").map((i) => i.title);
  const lead = day.label?.trim() ? [day.label.trim()] : sights.slice(0, 2);
  const travel = timeline && Math.round(timeline.travelMin) > 0 ? formatDuration(timeline.travelMin, lang) : "";
  return [...lead, t("board.railCards", { n: items.length }), travel].filter(Boolean).join(" · ");
}
