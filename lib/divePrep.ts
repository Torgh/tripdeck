import { tripDayDate } from "./itinerary";
import { isoDate } from "./time";
import { diveGas, type DivePrep, type DivePrepBasis, type Item, type Trip } from "./types";

/** The name of a preparation's status; a first check never says "prepared". */
export const prepLabel = (prep: DivePrep) => (prep.first && prep.status === "ready" ? "divePrep.firstReady" : `divePrep.${prep.status}`) as "divePrep.firstReady" | `divePrep.${DivePrep["status"]}`;

/** The next flight after a card, "YYYY-MM-DD HH:MM" (the date alone while its time is open). */
function nextFlight(trip: Trip, dayIndex: number, itemId: string): string | undefined {
  for (let d = dayIndex; d < trip.days.length; d++) {
    const ids = trip.days[d].itemIds;
    for (const id of d === dayIndex ? ids.slice(ids.indexOf(itemId) + 1) : ids) {
      const item = trip.items[id];
      const date = item?.transport?.kind === "flight" ? tripDayDate(trip, d) : undefined;
      if (date) return [isoDate(date), item.startTime].filter(Boolean).join(" ");
    }
  }
  return undefined;
}

/** What a preparation of this dive card is worked out from, as the plan has it now. */
export function prepBasis(trip: Trip, item: Item): DivePrepBasis {
  const dayIndex = trip.days.findIndex((d) => d.itemIds.includes(item.id));
  const date = dayIndex >= 0 ? tripDayDate(trip, dayIndex) : undefined;
  const basis: DivePrepBasis = {
    full: true,
    date: date && isoDate(date),
    startTime: item.startTime,
    site: item.dive?.site?.trim() || undefined,
    maxDepthM: item.dive?.maxDepthM,
    gas: item.dive && diveGas(item.dive),
    dives: item.dive?.dives,
    flight: dayIndex >= 0 ? nextFlight(trip, dayIndex, item.id) : undefined,
  };
  return Object.fromEntries(Object.entries(basis).filter(([, v]) => v !== undefined)) as DivePrepBasis;
}

export type PrepChange = Exclude<keyof DivePrepBasis, "full">;
const PARTS: PrepChange[] = ["date", "startTime", "site", "maxDepthM", "gas", "dives", "flight"];

// "9:30" is 09:30, and a name in capitals is the same name.
const plain = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase().replace(/\b(\d:\d\d)$/, "0$1") : v);

/**
 * What changed on the card since its dive was prepared; empty while the preparation still fits, and for
 * one saved before TripDeck kept what it was based on.
 */
export function prepChanges(trip: Trip, item: Item): PrepChange[] {
  const basis = item.dive?.prep?.basis;
  if (!basis) return [];
  const now = prepBasis(trip, item);
  return PARTS.filter((part) => (basis.full || basis[part] !== undefined) && plain(basis[part]) !== plain(now[part]));
}
