import { haversineM } from "./geo";
import { dayFor } from "./participants";
import { dueAt, findBase, type DayTimeline } from "./timeline";
import { parseHm } from "./time";
import { leavesFrom, type Item, type LatLng, type Trip } from "./types";

/** Ideas this close to where the day is spent are worth suggesting for it. */
export const NEAR_KM = 30;
/** A day whose plan ends by then still has the afternoon free. */
const FREE_AFTER_MIN = 14 * 60;
/** On a day that ends with leaving, this much time before setting off is worth filling. */
const BEFORE_LEAVING_MIN = 4 * 60;
const MAX_IDEAS = 5;

/** Cards that are not something to do: they don't make a day busy and are not suggested. */
export const LOGISTICS = new Set<Item["type"]>(["stay", "transport", "rental"]);

export interface IdeaNearby {
  item: Item;
  km: number;
}

export interface FreeDay {
  dayIndex: number;
  dayId: string;
  /** Ideas near where the day is spent, nearest first. */
  ideas: IdeaNearby[];
}

/** Whether day `tl` still has time: nothing to do on it yet, or the plan ends by early afternoon. */
export function isFreeDay(trip: Trip, tl: DayTimeline): boolean {
  const doing = tl.entries.filter((e) => {
    const item = trip.items[e.itemId];
    return item && !LOGISTICS.has(item.type);
  });
  return doing.length === 0 || tl.endMin <= FREE_AFTER_MIN;
}

/**
 * Where day `dayIndex` is spent: the stay you sleep in that night, the places on the day itself and
 * where its flights and ferries arrive. The stay you wake up in counts only when you sleep there
 * again: on a day you move on, its time to spare is spent at the new place, not the one you left.
 * On the day you leave for good (the flight home) it counts only with time to spare before setting off.
 * Empty for a day with nothing located.
 */
export function dayPoints(trip: Trip, { dayIndex, entries }: DayTimeline): LatLng[] {
  const day = trip.days[dayIndex];
  const cards = day.itemIds.map((id) => trip.items[id]).filter((i): i is Item => !!i);
  const morning = findBase(trip, dayIndex);
  const night = findBase(trip, dayIndex + 1);
  const moving = !!night && morning?.id !== night.id;
  const leaving = night ? undefined : entries.findLast((e) => trip.items[e.itemId]?.type === "transport" && e.fixed);
  const setOff = leaving && (leaving.leaveBy ?? dueAt(trip.items[leaving.itemId]) ?? leaving.start);
  const gone = setOff !== undefined && setOff - (parseHm(day.startTime) ?? 9 * 60) < BEFORE_LEAVING_MIN;
  const stays = moving ? [night] : gone ? [] : [morning, night];
  // A flight or ferry leaves you where it arrives, not at the airport or pier you left from.
  const located = cards.flatMap((i) => (i.type === "transport" ? [i.transport?.toLocation] : [i.location]));
  return [...stays.map((s) => s?.location), ...located].filter((l): l is LatLng => !!l && Number.isFinite(l.lat));
}

/** The ideas to do within `NEAR_KM` of any of these points, nearest first. */
export function ideasNear(trip: Trip, points: LatLng[]): IdeaNearby[] {
  if (!points.length) return [];
  return trip.ideas
    .map((id) => trip.items[id])
    .filter((i): i is Item => !!i?.location && !LOGISTICS.has(i.type))
    .map((item) => ({ item, km: Math.min(...points.map((p) => haversineM(p, item.location!))) / 1000 }))
    .filter((n) => n.km <= NEAR_KM)
    .sort((a, b) => a.km - b.km);
}

/**
 * For each day with time to spare, the ideas (cards in Ideas, other than stays, transport and rentals)
 * within `NEAR_KM` of where the day is spent – e.g. the Cancún ideas for an empty day in Cancún.
 */
export function ideasForFreeDays(trip: Trip, timelines: DayTimeline[]): FreeDay[] {
  if (!trip.ideas.length) return [];
  return timelines.flatMap((tl) => {
    if (!isFreeDay(trip, tl)) return [];
    const points = dayPoints(trip, tl);
    if (!points.length) return [];
    const near = ideasNear(trip, points).slice(0, MAX_IDEAS);
    return near.length ? [{ dayIndex: tl.dayIndex, dayId: tl.dayId, ideas: near }] : [];
  });
}

/** Somebody waiting for the others this long has time for something of their own. */
export const WAIT_WORTH_MIN = 60;
/** …close to where they are. */
const WAIT_NEAR_KM = 5;
const MAX_WAIT_IDEAS = 2;

/** Time one part of the group has before meeting the others. */
export interface SpareTime {
  who: string[];
  min: number;
  /** The card they meet at. */
  meetId: string;
  /** The last card before it; none when their day starts with it. */
  afterId?: string;
  ideas: IdeaNearby[];
}

/** On a day the group splits up: who waits for the others, how long, and the ideas near where they are. */
export function spareTimes(trip: Trip, tl: DayTimeline): SpareTime[] {
  return tl.entries.flatMap((entry) =>
    (entry.ways ?? []).flatMap((way): SpareTime[] => {
      if (way.spareMin < WAIT_WORTH_MIN) return [];
      const mine = dayFor(tl, way.who[0]).entries;
      const afterId = mine[mine.findIndex((e) => e.itemId === entry.itemId) - 1]?.itemId;
      const from = way.fromId ? trip.items[way.fromId] : undefined;
      const at = from && leavesFrom(from);
      const ideas = !at
        ? []
        : trip.ideas
            .map((id) => trip.items[id])
            .filter((i): i is Item => !!i?.location && !LOGISTICS.has(i.type))
            .map((item) => ({ item, km: haversineM(at, item.location!) / 1000 }))
            .filter((n) => n.km <= WAIT_NEAR_KM)
            .sort((a, b) => a.km - b.km)
            .slice(0, MAX_WAIT_IDEAS);
      return [{ who: way.who, min: way.spareMin, meetId: entry.itemId, afterId, ideas }];
    }),
  );
}
