import type { LatLng, Trip } from "./types";

/** The skies a trip's tile can have: dark enough at every point for the white route on top. */
export const COVER_SKIES: [string, string][] = [
  ["#ea580c", "#be185d"],
  ["#0891b2", "#1e40af"],
  ["#059669", "#115e59"],
  ["#7c3aed", "#3730a3"],
  ["#db2777", "#6b21a8"],
  ["#b45309", "#7f1d1d"],
];

export interface TripCover {
  sky: [string, string];
  /** The trip's places in order, inside the 48 × 48 tile; fewer than two when it has no shape yet. */
  route: [number, number][];
}

const SIZE = 48;
/** Kept free around the route. */
const EDGE = 10;

function hash(text: string): number {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

/** The places of the trip in the order they are visited. Without the flights: home would squash the rest into a dot. */
function stops(trip: Trip): LatLng[] {
  return trip.days
    .flatMap((d) => d.itemIds.map((id) => trip.items[id]))
    .flatMap((i) => (i?.location && i.type !== "transport" && i.type !== "rental" ? [i.location] : []));
}

/** What a trip's tile on the trip list shows: a sky of its own and the outline of its route. */
export function tripCover(trip: Trip): TripCover {
  const sky = COVER_SKIES[hash(trip.id) % COVER_SKIES.length];
  const places = stops(trip);
  if (places.length < 2) return { sky, route: [] };
  const shrink = Math.cos((places[0].lat * Math.PI) / 180);
  const xs = places.map((p) => p.lng * shrink);
  const ys = places.map((p) => -p.lat);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top];
  const span = Math.max(width, height);
  // All in one spot: nothing to draw.
  if (span < 1e-4) return { sky, route: [] };
  const scale = (SIZE - 2 * EDGE) / span;
  const round = (n: number) => Math.round(n * 10) / 10;
  const route: [number, number][] = [];
  places.forEach((_, i) => {
    const x = round((SIZE - width * scale) / 2 + (xs[i] - left) * scale);
    const y = round((SIZE - height * scale) / 2 + (ys[i] - top) * scale);
    const last = route.at(-1);
    // Places next to each other are one point at this size.
    if (!last || Math.hypot(x - last[0], y - last[1]) >= 5) route.push([x, y]);
  });
  return { sky, route };
}
