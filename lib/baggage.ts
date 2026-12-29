import { participantsOf } from "./participants";
import type { Item, PackItem, Trip } from "./types";

/** The checked bag (or everything, on a boat that has one limit), or the cabin bag. */
export type Bag = "hold" | "cabin";

/** What one bag weighs: a traveller's, or with nobody named on the list the whole group's. */
export interface BagLoad {
  bag: Bag;
  /** A traveller's id; none: everything together. */
  who?: string;
  g: number;
  /** Things in it that have no weight yet. */
  unweighed: number;
}

/** A journey's limit against what is packed for it. */
export interface BagCheck {
  item: Item;
  dayIndex: number;
  bag: Bag;
  who?: string;
  g: number;
  limitG: number;
  overG: number;
}

const bagOf = (p: PackItem): Bag => (p.cabin ? "cabin" : "hold");
const travellers = (trip: Pick<Trip, "travellers">) => Object.keys(trip.travellers ?? {});

/** Whether the list says whose bag things are in. */
const shared = (trip: Trip): boolean =>
  travellers(trip).length > 1 && Object.values(trip.packing ?? {}).some((p) => p.who && trip.travellers?.[p.who]);

/**
 * The bags and their weights. Once things are marked with whose bag they are in, one per traveller;
 * those not marked yet are left out (`unassigned`).
 */
export function bagLoads(trip: Trip): BagLoad[] {
  const all = Object.values(trip.packing ?? {});
  const people = shared(trip) ? travellers(trip) : [undefined];
  return people.flatMap((who) =>
    (["hold", "cabin"] as const).flatMap((bag) => {
      const items = all.filter((p) => bagOf(p) === bag && (!who || p.who === who));
      if (!items.length) return [];
      return [{ bag, who, g: items.reduce((n, p) => n + (p.weightG ?? 0), 0), unweighed: items.filter((p) => !p.weightG).length }];
    }),
  );
}

/** Things with a weight that nobody has taken yet, on a list that says whose bag things are in. */
export const unassigned = (trip: Trip): PackItem[] =>
  shared(trip) ? Object.values(trip.packing ?? {}).filter((p) => p.weightG && !(p.who && trip.travellers?.[p.who])) : [];

/** Whether anything on the list has a weight: without one there is nothing to compare. */
export const isWeighed = (trip: Pick<Trip, "packing">): boolean => Object.values(trip.packing ?? {}).some((p) => p.weightG);

/** The journeys that limit the baggage, in the order of the trip. */
export function baggageLimits(trip: Trip): { item: Item; dayIndex: number }[] {
  return trip.days.flatMap((day, dayIndex) =>
    day.itemIds.flatMap((id) => {
      const item = trip.items[id];
      return item?.transport?.bagKg || item?.transport?.cabinKg ? [{ item, dayIndex }] : [];
    }),
  );
}

/**
 * Every limit against the bags it is for. A limit is per person: while the list does not say whose
 * things are whose, the whole group's things are held against everybody's limits together.
 */
export function baggageChecks(trip: Trip): BagCheck[] {
  if (!isWeighed(trip)) return [];
  const loads = bagLoads(trip);
  return baggageLimits(trip).flatMap(({ item, dayIndex }) => {
    const going = participantsOf(trip, item) ?? travellers(trip);
    return loads.flatMap((load): BagCheck[] => {
      const kg = load.bag === "hold" ? item.transport!.bagKg : item.transport!.cabinKg;
      if (!kg || (load.who && !going.includes(load.who))) return [];
      const limitG = kg * 1000 * (load.who ? 1 : Math.max(1, going.length));
      return [{ item, dayIndex, bag: load.bag, who: load.who, g: load.g, limitG, overG: Math.max(0, load.g - limitG) }];
    });
  });
}

/** "1,2" or "1.2" kg as grams; undefined for anything that is no weight. */
export function parseKg(text: string): number | undefined {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() && Number.isFinite(n) && n > 0 && n <= 200 ? Math.round(n * 1000) : undefined;
}
