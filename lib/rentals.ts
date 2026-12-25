import { translator, type Lang } from "./i18n";
import { tripDayLabel } from "./itinerary";
import type { Item, RentalVehicle, TravelMode, Trip } from "./types";

/** A rental on one day of the trip: picked up, in use, or going back. */
export interface RentalDay {
  rental: Item;
  phase: "pickup" | "during" | "return";
  /** Days of the rental (24 h periods), at least 1. */
  days: number;
  /** "Sat 23 Jan" – the day it goes back. */
  returnLabel: string;
}

/** "Sat 23 Jan", or "Day 5" while the trip's dates are open. */
function dayName(trip: Trip, index: number, lang: Lang): string {
  return tripDayLabel(trip, index, lang) ?? translator(lang)("common.day", { day: index + 1 });
}

/** For each day, the rentals you have on it, in pick-up order. A rental from Ideas has no dates. */
export function rentalsOf(trip: Trip, lang: Lang = "en"): RentalDay[][] {
  const out: RentalDay[][] = trip.days.map(() => []);
  trip.days.forEach((day, start) => {
    for (const id of day.itemIds) {
      const rental = trip.items[id];
      if (rental?.type !== "rental") continue;
      const days = Math.max(1, rental.rental?.days ?? 1);
      const returnLabel = dayName(trip, start + days, lang);
      for (let i = start; i <= start + days && i < trip.days.length; i++) {
        out[i].push({ rental, days, returnLabel, phase: i === start ? "pickup" : i === start + days ? "return" : "during" });
      }
    }
  });
  return out;
}

export const VEHICLE_MODE: Record<RentalVehicle, TravelMode> = {
  car: "DRIVE",
  scooter: "TWO_WHEELER",
  motorbike: "TWO_WHEELER",
  bicycle: "BICYCLE",
};

/**
 * How you get to card `toId` unless a leg says otherwise. The trip's default mode – but when that is a
 * vehicle the trip rents (a scooter, a car, a bike), only while you have one: from the pick-up card on,
 * until the day it goes back. Before and after, it is a car (taxi or ride-hailing), so a scooter trip
 * doesn't ride a scooter from the airport you just landed at. With `fromId`, on the way back to a stay
 * checked in on an earlier day, the card you come from says which vehicles you have.
 */
export function defaultModeTo(trip: Trip, toId: string, fromId?: string): TravelMode {
  const rented = new Set<TravelMode>();
  const active: TravelMode[] = [];
  const dayWith = (id?: string) => trip.days.findIndex((d) => !!id && d.itemIds.includes(id));
  const place = (id?: string) => ({ day: dayWith(id), position: trip.days[dayWith(id)]?.itemIds.indexOf(id ?? "") ?? -1 });
  const to = place(toId);
  const from = place(fromId);
  const back = from.day > to.day || (from.day === to.day && from.position > to.position);
  // On the way back the card you come from counts itself: it may be the pick-up.
  const at = back ? { day: from.day, position: from.position + 1 } : to;
  trip.days.forEach((day, start) => {
    day.itemIds.forEach((id, position) => {
      const vehicle = trip.items[id]?.type === "rental" ? trip.items[id].rental?.vehicle : undefined;
      if (!vehicle) return;
      rented.add(VEHICLE_MODE[vehicle]);
      const end = start + Math.max(1, trip.items[id].rental?.days ?? 1);
      const pickedUp = at.day > start || (at.day === start && at.position > position);
      if (pickedUp && at.day <= end) active.push(VEHICLE_MODE[vehicle]);
    });
  });
  if (!rented.has(trip.defaultMode)) return trip.defaultMode;
  if (active.includes(trip.defaultMode)) return trip.defaultMode;
  return active[0] ?? "DRIVE";
}

/** "9 days · back Sat 23 Jan 18:00" for a rental picked up on day `dayIndex`; empty in Ideas. */
export function rentalSummary(trip: Trip, rental: Item, dayIndex: number, lang: Lang = "en"): string {
  const t = translator(lang);
  const days = Math.max(1, rental.rental?.days ?? 1);
  const length = t("rental.days", { n: days });
  if (dayIndex < 0) return length;
  const back = dayName(trip, dayIndex + days, lang);
  return t("rental.back", { length, date: `${back}${rental.rental?.returnTime ? ` ${rental.rental.returnTime}` : ""}` });
}
