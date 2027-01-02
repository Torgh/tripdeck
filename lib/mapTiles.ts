import type { LatLng, Trip } from "./types";
import { decodePolyline, haversineM } from "./geo";

/** A map tile, "z/x/y". */
export type TileId = string;

/** Free vector tiles, no key needed: both apps' map without a Google key. */
export const openFreeMapStyle = (dark: boolean) => `https://tiles.openfreemap.org/styles/${dark ? "dark" : "liberty"}`;

/** OpenFreeMap allows 3,000 tiles in one download; far fewer show a trip well. */
export const MAX_TILES = 1500;
/** Zoom levels that show the whole trip, then the ones only around its stops, with how far around (km). */
const OVERVIEW_ZOOM = 10;
const OVERVIEW_TILES = 64;
const AROUND_KM: Record<number, number> = { 11: 12, 12: 8, 13: 4, 14: 2 };
/** Roads between the stops are kept up to this zoom. */
const ROUTE_ZOOM = 12;

function tileOf({ lat, lng }: LatLng, z: number): [number, number] {
  const n = 2 ** z;
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const clamp = (v: number) => Math.max(0, Math.min(n - 1, Math.floor(v)));
  return [clamp(((lng + 180) / 360) * n), clamp(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n)];
}

/** Moves a point by kilometres east and north. */
const offset = (p: LatLng, east: number, north: number): LatLng => ({
  lat: p.lat + north / 111,
  lng: p.lng + east / (111 * Math.max(0.1, Math.cos((p.lat * Math.PI) / 180))),
});

function box(a: LatLng, b: LatLng, z: number): [number, number][] {
  const [x1, y1] = tileOf({ lat: Math.max(a.lat, b.lat), lng: Math.min(a.lng, b.lng) }, z);
  const [x2, y2] = tileOf({ lat: Math.min(a.lat, b.lat), lng: Math.max(a.lng, b.lng) }, z);
  const out: [number, number][] = [];
  for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) out.push([x, y]);
  return out;
}

/** Every place the trip's cards have: where they are, meet, drop off and stop on a tour. */
export function tripPoints(trip: Trip): LatLng[] {
  return Object.values(trip.items).flatMap((i) =>
    [i.location, i.meeting?.location, i.rental?.returnLocation, ...(i.tour?.stops.map((s) => s.location) ?? [])].filter((p) => !!p),
  );
}

/**
 * The tiles to keep for a trip, the most useful first: the whole trip from afar, then the roads
 * between its stops and the streets around them. Cut at `max`, so a long trip loses only close-ups.
 */
export function tripTiles(trip: Trip, max = MAX_TILES): TileId[] {
  const points = tripPoints(trip);
  if (!points.length) return [];
  const out = new Set<TileId>();
  const add = (z: number, tiles: [number, number][]) => tiles.forEach(([x, y]) => out.add(`${z}/${x}/${y}`));
  const around = (p: LatLng, km: number, z: number) => box(offset(p, -km, km), offset(p, km, -km), z);
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const northWest = offset({ lat: Math.max(...lats), lng: Math.min(...lngs) }, -15, 15);
  const southEast = offset({ lat: Math.min(...lats), lng: Math.max(...lngs) }, 15, -15);
  const routes = Object.values(trip.legs).flatMap((l) => (l.result?.polyline ? decodePolyline(l.result.polyline) : []));

  for (let z = 0; z <= OVERVIEW_ZOOM; z++) {
    const all = box(northWest, southEast, z);
    // A trip across the world: the ground between its places is not worth keeping up close.
    if (all.length <= OVERVIEW_TILES) add(z, all);
    else points.forEach((p) => add(z, around(p, 15, z)));
  }
  // Nearest first at every zoom, so a cut takes the outskirts and never a whole stop.
  const near = Object.entries(AROUND_KM).flatMap(([zoom, km]) =>
    points.flatMap((p) => {
      const z = Number(zoom);
      const [cx, cy] = tileOf(p, z);
      return around(p, km, z).map(([x, y]) => ({ z, x, y, ring: Math.max(Math.abs(x - cx), Math.abs(y - cy)) }));
    }),
  );
  const addNear = (ring: (r: number) => boolean) =>
    near
      .filter((n) => ring(n.ring))
      .sort((a, b) => a.ring - b.ring)
      .forEach(({ z, x, y }) => add(z, [[x, y]]));
  addNear((r) => r === 0);
  for (let z = OVERVIEW_ZOOM + 1; z <= ROUTE_ZOOM; z++) add(z, routes.map((p) => tileOf(p, z)));
  addNear((r) => r > 0);
  return [...out].slice(0, max);
}

/** Whether every place of the trip is within the area kept for `kept` places. */
export function coversTrip(kept: LatLng[], trip: Trip): boolean {
  return tripPoints(trip).every((p) => kept.some((k) => haversineM(k, p) <= AROUND_KM[13] * 1000));
}
