import { haversineM } from "./geo";
import type { LatLng, TransportDetails } from "./types";

/** "Lotnisko Chopina (WAW)" → "WAW": an airport goes on a card by its code. */
export const shortName = (name: string) => name.match(/\(([A-Z]{3})\)$/)?.[1] ?? name;

/** Farther than this from the place before it, a picked place is another airport or station. */
const SAME_END_M = 3_000;

/** The name on the card of a journey's end once `place` is picked for it: one typed by hand stays while the place is the same. */
export function endLabel(label: string | undefined, before: LatLng | undefined, place: LatLng & { name: string }): string {
  const moved = !!before && haversineM(before, place) > SAME_END_M;
  return label?.trim() && !moved ? label : shortName(place.name);
}

type Ends = Pick<TransportDetails, "from" | "to">;

/** "KRK → FCO": what a journey is called unless it is given a name. */
export const journeyTitle = (ends: Ends | undefined) => [ends?.from?.trim(), ends?.to?.trim()].filter(Boolean).join(" → ");

/** The title after a journey's ends changed: one made of the ends follows them, one given by hand stays. */
export function retitle(title: string, before: Ends | undefined, after: Ends | undefined): string {
  return title && title.trim() === journeyTitle(before) ? journeyTitle(after) : title;
}
