import { haversineM, WITHIN_REACH_M } from "./geo";
import type { SearchOptions } from "./googlePlaces";
import { followMapsLink, isShortMapsLink } from "./mapsLink";
import type { PlaceResult } from "./server/google";

/** How far a found place may be from where a link points and still be the same place. */
const SAME_PLACE_M = 300;

type Search = (query: string, opts: SearchOptions) => Promise<PlaceResult[]>;

/**
 * Searches for `query`, or – for a link from Google Maps' Share button – for the place it leads to.
 * The PC's server and the phone app differ only in how they search and follow a redirect.
 */
export async function searchOrOpenLink(
  query: string,
  opts: SearchOptions,
  search: Search,
  nextUrl: (url: string) => Promise<string | undefined>,
): Promise<PlaceResult[]> {
  if (!isShortMapsLink(query)) {
    const places = await search(query, opts);
    const { bias } = opts;
    if (!bias) return places;
    // "Airport" on a trip to Lisbon: Lisbon's before the ones at home, which one may still want.
    const near = (p: PlaceResult) => haversineM(bias, p) <= WITHIN_REACH_M;
    return [...places.filter(near), ...places.filter((p) => !near(p))];
  }
  const { point, name } = (await followMapsLink(query, nextUrl)) ?? {};
  const found = name ? await search(name.slice(0, 200), { ...opts, bias: point ?? opts.bias }).catch(() => []) : [];
  if (!point) return found;
  const here = found.filter((p) => haversineM(p, point) <= SAME_PLACE_M);
  if (here.length) return here;
  const at = `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
  return [{ placeId: "", name: name ?? at, address: name ? at : undefined, ...point, googleMapsUri: query.trim() }];
}
