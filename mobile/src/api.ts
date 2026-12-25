import { CapacitorHttp } from "@capacitor/core";
import { answerLocally } from "@/lib/api";
import { climateUrl, fetchClimate } from "@/lib/climateSource";
import type { ForecastPoint } from "@/lib/forecast";
import { fetchForecast } from "@/lib/forecastSource";
import { PLACE_FIELDS, PLACES_URL, textSearchBody, toPlace, type RawPlace, type SearchOptions } from "@/lib/googlePlaces";
import { translate } from "@/lib/i18n";
import { ratesUrl, toRates, type Rates } from "@/lib/money";
import { prepareDay, type DayInput } from "@/lib/optimizeDay";
import { searchOrOpenLink } from "@/lib/placeSearch";
import { HttpError } from "@/lib/server/errors";
import type { PlaceResult } from "@/lib/server/google";
import { osmArea, osmElevations, osmMatrix, osmNearby, osmRoute, osmSearch, osmSuggest } from "@/lib/server/osm";
import type { Lang } from "@/lib/i18n";
import type { LatLng, RoutableMode } from "@/lib/types";
import { readLang } from "@/lib/useLang";
import { GOOGLE_KEY } from "./googleKey";

/**
 * The phone has no TripDeck server, so it answers the desktop app's API routes (app/api) itself, from
 * the same free services the desktop uses without a Google key: OpenStreetMap for places and routes,
 * Open-Meteo for heights, time zones and climate, frankfurter.dev for exchange rates.
 */
const routes: Record<string, (body: never) => Promise<unknown>> = {
  "/api/places/search": async ({ query, ...opts }: Search) => ({
    places: await searchOrOpenLink(query.trim(), { ...opts, maxResults: 8 }, searchPlaces, nextUrl),
  }),
  "/api/places/suggest": async ({ query, ...opts }: Search) => ({ places: await osmSuggest(query.trim(), { ...opts, maxResults: 5 }) }),
  "/api/places/area": async ({ query }: { query: string }) => ({ area: (await osmArea(query)) ?? null }),
  "/api/places/nearby": async ({ center, radiusKm, categories, lang }: { center: LatLng; radiusKm: number; categories?: string[]; lang?: Lang }) => ({
    places: await osmNearby({ center, radiusM: radiusKm * 1000, categories, lang, maxResults: 20 }),
  }),
  "/api/route": async ({ origin, destination, mode }: { origin: LatLng; destination: LatLng; mode: RoutableMode }) => {
    // Not "no such route" (404): that would wipe the timetable route the PC saved with the trip.
    if (mode === "TRANSIT") throw new HttpError(502, "Public-transport routes come from the PC.", "transitPc");
    return { route: await inTurn(() => osmRoute(origin, destination, mode)) };
  },
  "/api/elevation": async ({ points }: { points: LatLng[] }) => ({ elevations: await osmElevations(points) }),
  "/api/timezone": timeZone,
  "/api/climate": async ({ points }: { points: LatLng[] }) => ({ climates: await Promise.all(points.map((p) => fetchClimate(climateUrl(p)))) }),
  "/api/forecast": async ({ points }: { points: ForecastPoint[] }) => ({ forecasts: await Promise.all(points.map(fetchForecast)) }),
  "/api/rates": ({ base }: { base: string }) => rates(base),
  "/api/ai/optimize": async (input: DayInput) => {
    const { baselineIdx, answer } = await prepareDay(input, osmMatrix);
    return answer(baselineIdx, translate(readLang(), "optimize.fallback"));
  },
};

type Search = { query: string } & SearchOptions;

/** Google's search when the build has the user's own key, as on their PC; otherwise, or when it fails, OpenStreetMap's. */
async function searchPlaces(query: string, opts: SearchOptions): Promise<PlaceResult[]> {
  if (GOOGLE_KEY) {
    try {
      const res = await fetch(`${PLACES_URL}/places:searchText`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": GOOGLE_KEY,
          "X-Goog-FieldMask": PLACE_FIELDS.map((f) => `places.${f}`).join(","),
        },
        body: JSON.stringify(textSearchBody(query, opts)),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return (((await res.json()) as { places?: RawPlace[] }).places ?? []).map(toPlace);
      console.warn(`Google Places: ${res.status}; using OpenStreetMap.`);
    } catch {
      // offline, or Google out of reach
    }
  }
  return osmSearch(query, opts);
}

/** Where a redirect leads. Asked natively: a page may not read another site's redirects. */
async function nextUrl(url: string): Promise<string | undefined> {
  const { headers } = await CapacitorHttp.get({ url, disableRedirects: true, connectTimeout: 10_000, readTimeout: 10_000 });
  return Object.entries(headers).find(([name]) => name.toLowerCase() === "location")?.[1];
}

/** The public routing server asks for one request a second; a trip opened for the first time has many legs. */
const ROUTE_GAP_MS = 1100;
let lastRoute: Promise<unknown> = Promise.resolve();

function inTurn<T>(ask: () => Promise<T>): Promise<T> {
  const mine = lastRoute.then(ask);
  const gap = () => new Promise((resolve) => setTimeout(resolve, ROUTE_GAP_MS));
  lastRoute = mine.then(gap, gap);
  return mine;
}

async function get<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new HttpError(503, "You appear to be offline.", "offline");
  }
  if (!res.ok) throw new HttpError(502, `Request failed (${res.status}).`, "failed");
  return (await res.json()) as T;
}

async function timeZone({ lat, lng }: LatLng) {
  const data = await get<{ timezone?: string }>(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&timezone=auto&forecast_days=1`,
  );
  if (!data.timezone) throw new HttpError(502, "Time zone unavailable.", "failed");
  return { timeZone: data.timezone };
}

async function rates(base: string): Promise<Rates> {
  return toRates(await get<Rates>(ratesUrl(base)));
}

export function answerApiOnPhone() {
  answerLocally((url, body) => {
    const route = routes[url];
    return route ? route(body as never) : Promise.reject(new HttpError(404, `Not available on the phone: ${url}`));
  });
}
