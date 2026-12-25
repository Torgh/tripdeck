import type { SearchOptions } from "../googlePlaces";
import { searchOrOpenLink } from "../placeSearch";
import type { Lang } from "../i18n";
import type { LatLng, RoutableMode, RouteTime } from "../types";
import { readConfig } from "./config";
import { HttpError } from "./errors";
import * as google from "./google";
import * as osm from "./osm";

export type { PlaceResult, RouteOut } from "./google";
export { OSM_CATEGORIES } from "./osm";

export type MapsProvider = "google" | "osm";

export function mapsProvider(): MapsProvider {
  return readConfig().googleMapsServerKey ? "google" : "osm";
}

/**
 * Uses Google when a key is configured and falls back to OpenStreetMap when Google is
 * unavailable (API not enabled, quota, network) – so a half-configured key never blocks planning.
 */
async function withFallback<T>(viaGoogle: () => Promise<T>, viaOsm: () => Promise<T>): Promise<T> {
  if (mapsProvider() === "osm") return viaOsm();
  try {
    return await viaGoogle();
  } catch (err) {
    if (err instanceof HttpError && (err.status === 503 || err.status === 502)) {
      console.warn(`Google Maps unavailable (${err.message}); using OpenStreetMap.`);
      return viaOsm();
    }
    throw err;
  }
}

/** Where a redirect leads, without going there. */
async function nextUrl(url: string): Promise<string | undefined> {
  const res = await fetch(url, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10_000) });
  return res.headers.get("location") ?? undefined;
}

/** Places by name, or the one a link from Google Maps' Share button leads to. */
export function searchPlaces(query: string, opts: SearchOptions = {}) {
  const search = (text: string, o: SearchOptions) =>
    withFallback(
      () => google.searchText(text, o),
      () => osm.osmSearch(text, o),
    );
  return searchOrOpenLink(query, opts, search, nextUrl);
}

/** Google place types for the same categories the OSM provider understands. */
const GOOGLE_TYPES: Record<string, string[]> = {
  sights: ["tourist_attraction", "historical_landmark", "museum"],
  nature: ["park", "national_park", "hiking_area", "beach"],
  beaches: ["beach"],
  viewpoints: ["observation_deck", "tourist_attraction"],
  museums: ["museum", "art_gallery"],
  food: ["restaurant", "cafe"],
  diving: ["tourist_attraction"],
};

export function nearbyPlaces(opts: { center: LatLng; radiusM: number; categories?: string[]; maxResults?: number; lang?: Lang }) {
  const cats = opts.categories?.length ? opts.categories : ["sights", "nature"];
  return withFallback(
    () =>
      google.searchNearby({
        center: opts.center,
        radiusM: opts.radiusM,
        maxResults: opts.maxResults,
        includedTypes: [...new Set(cats.flatMap((c) => GOOGLE_TYPES[c] ?? []))],
      }),
    () => osm.osmNearby({ ...opts, categories: cats }),
  );
}

export function placeDetails(placeId: string) {
  if (placeId.startsWith("osm:")) throw new HttpError(404, "Details are only available for Google places.");
  return google.placeDetails(placeId);
}

/** `time` plans public transport for a given departure (or arrival); OpenStreetMap has no timetables and ignores it. */
export function computeRoute(origin: LatLng, destination: LatLng, mode: RoutableMode, time?: RouteTime) {
  return withFallback(
    () => google.computeRoute(origin, destination, mode, time),
    () => osm.osmRoute(origin, destination, mode),
  );
}

export function routeMatrix(points: LatLng[], mode: RoutableMode) {
  return withFallback(
    () => google.routeMatrix(points, mode),
    () => osm.osmMatrix(points, mode),
  );
}

/** The IANA time zone at a point. Google only – without a Google key there is none (503). */
export function timeZone(point: LatLng): Promise<string> {
  if (mapsProvider() === "osm") throw new HttpError(503, "Time zones need a Google Maps key.");
  return google.timeZoneAt(point);
}

/** Elevations in metres for up to 100 points, in their order. */
export function elevations(points: LatLng[]) {
  return withFallback(
    () => google.elevations(points),
    () => osm.osmElevations(points),
  );
}

export async function elevation(point: LatLng) {
  return (await elevations([point]))[0];
}
