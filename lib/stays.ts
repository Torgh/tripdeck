import { participantsOf } from "./participants";
import { parseHm } from "./time";
import { durationOf, findBase } from "./timeline";
import type { Item, Trip } from "./types";

/** Where the night after a day is spent. */
export type Night =
  | { kind: "stay"; stay: Item; night: number; nights: number; colorKey: string }
  | { kind: "transport"; item: Item }
  | { kind: "none" }
  /** The night after the last day: the trip is over. */
  | { kind: "end" };

/** Stays at the same place (e.g. two bookings at one hotel) share a colour. */
export const stayColorKey = (stay: Item) => stay.title.trim().toLowerCase();

/** Landing before this, you still want a bed for what is left of the night. */
const MORNING_MIN = 1440 + 4 * 60;
/** A departure this late with no arrival time yet is taken for an overnight one. */
const NIGHT_DEPARTURE_MIN = 20 * 60;

/** Whether a journey that ends the day goes on through the night; an hour's flight at noon does not. */
function throughTheNight(item: Item): boolean {
  const start = parseHm(item.startTime);
  if (start === undefined) return true; // no time yet: nothing says it does not
  return item.durationMin === undefined ? start >= NIGHT_DEPARTURE_MIN : start + durationOf(item) >= MORNING_MIN;
}

/** Each traveller's cards of a day when the group splits up, else the day's cards once. */
function cardsByPerson(trip: Trip, itemIds: string[]): Item[][] {
  const cards = itemIds.map((id) => trip.items[id]).filter((i): i is Item => !!i);
  if (!cards.some((i) => participantsOf(trip, i))) return [cards];
  return Object.keys(trip.travellers ?? {}).map((person) => cards.filter((i) => participantsOf(trip, i)?.includes(person) ?? true));
}

/** One entry per day: where you sleep after that day. */
export function nightsOf(trip: Trip): Night[] {
  const checkInDay = new Map<string, number>();
  trip.days.forEach((d, i) => d.itemIds.forEach((id) => checkInDay.set(id, i)));

  return trip.days.map((day, i): Night => {
    // The stay you wake up in tomorrow is the one you sleep in tonight.
    const stay = findBase(trip, i + 1);
    if (stay) {
      const nights = Math.max(1, stay.stay?.nights ?? 1);
      const night = i - (checkInDay.get(stay.id) ?? i) + 1;
      return { kind: "stay", stay, night, nights, colorKey: stayColorKey(stay) };
    }
    if (i === trip.days.length - 1) return { kind: "end" };
    // Everybody ends the day travelling, or starts the next one before dawn on a flight / boat.
    const lasts = cardsByPerson(trip, day.itemIds).map((cards) => cards.at(-1));
    if (lasts.every((last) => last?.type === "transport" && throughTheNight(last))) return { kind: "transport", item: lasts[0]! };
    const firsts = cardsByPerson(trip, trip.days[i + 1].itemIds).map((cards) => cards[0]);
    if (firsts.every((first) => first?.type === "transport" && (parseHm(first.startTime) ?? Infinity) < 6 * 60)) {
      return { kind: "transport", item: firsts[0]! };
    }
    return { kind: "none" };
  });
}

/** Colour slot per stay, in order of first check-in. */
export function stayColorIndex(nights: Night[]): Map<string, number> {
  const slots = new Map<string, number>();
  for (const n of nights) if (n.kind === "stay" && !slots.has(n.colorKey)) slots.set(n.colorKey, slots.size);
  return slots;
}
