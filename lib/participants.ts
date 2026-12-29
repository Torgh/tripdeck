import type { DayTimeline, TimelineEntry } from "./timeline";
import type { Item, Traveller, Trip } from "./types";

/**
 * Who takes part in a card. Most cards are for everybody and say nothing; on a day the group splits up
 * (one dives, the other goes to the market) a card names its people in `Item.who`.
 */

/** Everybody sleeps somewhere and shares the car: these cards are always for the whole group. */
const FOR_ALL = new Set<Item["type"]>(["stay", "rental"]);

const travellersOf = (trip: Pick<Trip, "travellers">): Traveller[] => Object.values(trip.travellers ?? {});

/** Whether cards can name their people: somebody has to be left out for it to mean anything. */
export const canSplit = (trip: Pick<Trip, "travellers">): boolean => travellersOf(trip).length >= 2;

/** Whether this type of card can be for some of the group only. */
export const splitType = (type: Item["type"]): boolean => !FOR_ALL.has(type);

/**
 * The travellers (ids, in the trip's order) a card is for; undefined when it is for everybody – also
 * when it names all of them, or only people who are no longer on the trip.
 */
export function participantsOf(trip: Pick<Trip, "travellers">, item: Pick<Item, "who" | "type">): string[] | undefined {
  if (!item.who?.length || FOR_ALL.has(item.type)) return undefined;
  const all = travellersOf(trip);
  const who = all.filter((p) => item.who!.includes(p.id)).map((p) => p.id);
  return who.length && who.length < all.length ? who : undefined;
}

/** "Ala, Tomek"; undefined for a card for everybody. */
export function whoText(trip: Pick<Trip, "travellers">, who: string[] | undefined): string | undefined {
  return who?.map((id) => trip.travellers?.[id]?.name ?? "").filter(Boolean).join(", ") || undefined;
}

/** Whether somebody does something on their own that day. */
export const isSplitDay = (tl: DayTimeline | undefined): boolean => !!tl?.entries.some((e) => e.who);

/** The travellers' slots for colours, in the trip's order. */
export function travellerSlot(trip: Pick<Trip, "travellers">, id: string): number {
  return Math.max(0, travellersOf(trip).findIndex((p) => p.id === id)) % 4;
}

export interface Lane {
  who: string[];
  itemIds: string[];
}

/** A stretch of the day: cards everybody goes to, or the lanes of a group that is apart. */
export type Stretch = { kind: "together"; itemIds: string[] } | { kind: "apart"; lanes: Lane[] };

/**
 * The day's cards as they are shown: together, or in a lane per person (or pair) while apart. A card
 * joins the lane of the same people unless somebody in it was in a later lane in between – then it
 * starts a new one, so nobody's own order ever changes.
 */
export function stretchesOf(trip: Pick<Trip, "travellers" | "items">, itemIds: string[]): Stretch[] {
  const out: Stretch[] = [];
  for (const id of itemIds) {
    const item = trip.items[id];
    const who = item && participantsOf(trip, item);
    const last = out.at(-1);
    if (!who) {
      if (last?.kind === "together") last.itemIds.push(id);
      else out.push({ kind: "together", itemIds: [id] });
      continue;
    }
    if (last?.kind !== "apart") {
      out.push({ kind: "apart", lanes: [{ who, itemIds: [id] }] });
      continue;
    }
    const at = last.lanes.findLastIndex((l) => l.who.some((p) => who.includes(p)));
    const lane = last.lanes[at];
    if (lane && lane.who.join() === who.join()) lane.itemIds.push(id);
    else last.lanes.push({ who, itemIds: [id] });
  }
  return out;
}

/** The cards in the order they are shown: lane by lane while the group is apart. */
export const shownOrder = (trip: Pick<Trip, "travellers" | "items">, itemIds: string[]): string[] =>
  stretchesOf(trip, itemIds).flatMap((s) => (s.kind === "together" ? s.itemIds : s.lanes.flatMap((l) => l.itemIds)));

/** Every day's cards in the order they are shown, so dragging a card moves it where it seems to go. */
export function orderLanes(trip: Trip): Trip {
  if (!canSplit(trip)) return trip;
  let changed = false;
  const days = trip.days.map((d) => {
    const itemIds = shownOrder(trip, d.itemIds);
    if (itemIds.every((id, i) => id === d.itemIds[i])) return d;
    changed = true;
    return { ...d, itemIds };
  });
  return changed ? { ...trip, days } : trip;
}

/** Whether `person` goes to the card; without a person, everybody's cards count. */
export const takesPart = (entry: Pick<TimelineEntry, "who">, person: string | undefined): boolean =>
  !person || !entry.who || entry.who.includes(person);

/** The entry as `person` gets to it: their own way there when the group comes from different places. */
function entryFor(entry: TimelineEntry, person: string): TimelineEntry {
  const way = entry.ways?.find((w) => w.who.includes(person));
  if (!way) return entry;
  const { fromId, legMin, legEstimated, legAt, leaveBy, exitMin } = way;
  return { ...entry, fromId, legMin, legEstimated, legAt, leaveBy, exitMin, ways: undefined };
}

/** One person's day; the whole plan without a person, or when they are not on the trip. */
export function dayFor(tl: DayTimeline, person: string | undefined): DayTimeline {
  if (!person || !isSplitDay(tl)) return tl;
  const entries = tl.entries.filter((e) => takesPart(e, person)).map((e) => entryFor(e, person));
  const goesBack = !!tl.back && takesPart(tl.back, person) && (tl.back.ways?.some((w) => w.who.includes(person)) ?? true);
  const back = goesBack ? entryFor(tl.back!, person) : undefined;
  const mine = back && tl.back?.ways?.find((w) => w.who.includes(person));
  return {
    ...tl,
    entries,
    back: back && mine ? { ...back, start: mine.at, end: mine.at } : back,
    travelMin: [...entries, ...(back ? [back] : [])].reduce((n, e) => n + (e.legMin ?? 0), 0),
    endMin: entries.at(-1)?.end ?? tl.endMin,
  };
}

/** One way between two cards that somebody takes that day. */
export type Way = Pick<TimelineEntry, "fromId" | "legMin" | "legEstimated" | "legAt" | "leaveBy" | "exitMin" | "itemId"> & { who?: string[] };

/** Every way of the day, also those of people arriving from elsewhere and back to the stay. */
export function waysOf(tl: Pick<DayTimeline, "entries"> & { back?: TimelineEntry }): Way[] {
  return [...tl.entries, ...(tl.back ? [tl.back] : [])].flatMap((e): Way[] =>
    e.ways ? e.ways.map((w) => ({ ...w, itemId: e.itemId })) : [{ ...e }],
  );
}
