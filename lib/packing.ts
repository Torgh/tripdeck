import type { MonthClimate } from "./climate";
import { countryName, countryOf } from "./entry";
import { LANGS, translator, type Lang } from "./i18n";
import type { PackGroup, PackItem, Trip } from "./types";

export const PACK_GROUPS: PackGroup[] = ["documents", "clothes", "health", "tech", "dive", "other"];

/** What TripDeck can suggest; `packing.items` in lib/i18n has their names. */
const SUGGESTED = {
  id: "documents",
  insurance: "documents",
  cards: "documents",
  licence: "documents",
  clothes: "clothes",
  swimwear: "clothes",
  sunHat: "clothes",
  rainJacket: "clothes",
  warmJacket: "clothes",
  shoes: "clothes",
  toiletries: "health",
  medicines: "health",
  sunscreen: "health",
  repellent: "health",
  seasickness: "health",
  chargers: "tech",
  powerBank: "tech",
  adapter: "tech",
  divingCard: "dive",
  diveInsurance: "dive",
  diveComputer: "dive",
  maskAndFins: "dive",
} as const satisfies Record<string, PackGroup>;
export type SuggestionKey = keyof typeof SUGGESTED;

const isSuggestion = (key: string | undefined): key is SuggestionKey => !!key && key in SUGGESTED;

/** Typical weather that changes what to take: hot from a 26 °C high, cold from a 8 °C low, wet from 8 rainy days a month. */
const HOT_C = 26;
const COLD_C = 8;
const WET_DAYS = 8;

/** Countries whose sockets all take the same plugs (types C, E and F). */
const EURO_PLUGS = "AD AL AT BA BE BG CZ DE EE ES FI FR GR HR HU IS LT LU LV MC ME MK NL NO PL PT RO RS SE SI SK TR UA XK".split(" ");
let euroNames: Set<string> | undefined;

/** Whether the plugs from home fit everywhere on the trip; false while its countries or the home are not known. */
function samePlugs(trip: Trip): boolean {
  const home = trip.passports ?? [];
  if (!home.length || !home.every((code) => EURO_PLUGS.includes(code))) return false;
  // Addresses name the country in the language they were searched in.
  euroNames ??= new Set(LANGS.flatMap((lang) => EURO_PLUGS.map((code) => countryName(code, lang).toLowerCase())));
  const places = trip.days.flatMap((d) => d.itemIds).map((id) => trip.items[id]?.type === "transport" ? trip.items[id].transport?.toLocation : trip.items[id]?.location);
  const countries = places.flatMap((p) => (p ? [countryOf(p.address)?.toLowerCase()] : []));
  return countries.length > 0 && countries.every((c) => !!c && euroNames!.has(c));
}

/**
 * What this trip calls for, from its plan – a licence for a rental, a diver's card for dives – and,
 * once it is known, the usual weather of its months.
 */
export function packingSuggestions(trip: Trip, climate: MonthClimate[] = []): SuggestionKey[] {
  const items = trip.days.flatMap((d) => d.itemIds).map((id) => trip.items[id]).filter((i) => !!i);
  const has = (test: (i: (typeof items)[number]) => unknown) => items.some(test);
  const dives = has((i) => i.type === "dive");
  const boat = dives || has((i) => i.transport?.kind === "ferry" || i.transport?.kind === "boat");
  const flight = has((i) => i.transport?.kind === "flight");
  const motor = has((i) => i.rental && i.rental.vehicle !== "bicycle");
  const hot = climate.some((c) => c.highC >= HOT_C);
  const cold = climate.some((c) => c.lowC <= COLD_C);
  const wet = climate.some((c) => c.rainDays >= WET_DAYS);
  // The diver's own gear is on the list piece by piece.
  const gear = Object.values(trip.packing ?? {}).some((p) => p.diveDeck);
  const wanted: Record<SuggestionKey, boolean> = {
    id: true,
    insurance: true,
    cards: true,
    licence: motor,
    clothes: true,
    swimwear: dives || hot,
    sunHat: hot,
    rainJacket: wet,
    warmJacket: cold,
    shoes: true,
    toiletries: true,
    medicines: true,
    sunscreen: hot || dives,
    repellent: hot,
    seasickness: boat,
    chargers: true,
    powerBank: true,
    adapter: flight && !samePlugs(trip),
    divingCard: dives,
    diveInsurance: dives,
    diveComputer: dives && !gear,
    maskAndFins: dives && !gear,
  };
  const listed = new Set(Object.values(trip.packing ?? {}).map((p) => p.key));
  return (Object.keys(wanted) as SuggestionKey[]).filter((key) => wanted[key] && !listed.has(key));
}

export function suggestionLabel(key: SuggestionKey, trip: Pick<Trip, "days">, lang: Lang): string {
  return translator(lang)(`packing.items.${key}`, { n: Math.max(1, trip.days.length) });
}

export function suggestedItem(key: SuggestionKey, id: string): PackItem {
  return { id, key, group: SUGGESTED[key] };
}

/** A suggested thing is named in the app's language; one typed in keeps its words. */
export function packLabel(item: PackItem, trip: Pick<Trip, "days">, lang: Lang): string {
  if (item.label) return item.label;
  return isSuggestion(item.key) ? suggestionLabel(item.key, trip, lang) : (item.key ?? "");
}

/** The list by group, in the order things were added; empty groups are left out. */
export function packingByGroup(trip: Pick<Trip, "packing">): { group: PackGroup; items: PackItem[] }[] {
  const all = Object.values(trip.packing ?? {});
  return PACK_GROUPS.map((group) => ({ group, items: all.filter((p) => (PACK_GROUPS.includes(p.group) ? p.group : "other") === group) })).filter(
    (g) => g.items.length > 0,
  );
}

export function packingProgress(trip: Pick<Trip, "packing">): { done: number; total: number } {
  const all = Object.values(trip.packing ?? {});
  return { done: all.filter((p) => p.done).length, total: all.length };
}
