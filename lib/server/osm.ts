import { haversineM, SUGGEST_REACH_M, type DestinationArea, type SearchBias } from "../geo";
import type { SearchOptions } from "../googlePlaces";
import type { Lang } from "../i18n";
import { inTurn } from "../inTurn";
import type { LatLng, RoutableMode } from "../types";
import { HttpError } from "./errors";
import type { PlaceResult, RouteOut } from "./google";

/**
 * Free OpenStreetMap-based services, used when no Google Maps key is configured:
 * Photon (search), Overpass (nearby places), FOSSGIS OSRM (routing) and Open-Meteo (elevation, time zones).
 * They are community-run: fine for personal planning, not for heavy traffic.
 */
// The phone app calls them from its WebView, which sends its own User-Agent.
const HEADERS: Record<string, string> =
  typeof window === "undefined" ? { "User-Agent": "TripDeck/0.1 (personal trip planner; https://github.com/)" } : {};

/** A server that takes the request and never answers would keep the browser's connections busy. */
const TIMEOUT_MS = 10_000;

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), ...init, headers: { ...HEADERS, ...init?.headers }, cache: "no-store" });
  } catch {
    throw new HttpError(503, "OpenStreetMap services are unreachable – are you online?", "offline");
  }
  if (res.status === 429) throw new HttpError(503, "OpenStreetMap service is busy – try again in a minute.", "busy");
  if (!res.ok) throw new HttpError(502, `OpenStreetMap service error ${res.status}`, "failed");
  return (await res.json()) as T;
}

// ---------- Search (Photon) ----------

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    district?: string;
    state?: string;
    country?: string;
    countrycode?: string;
  };
}

const OSM_TYPE: Record<string, string> = { N: "node", W: "way", R: "relation" };

/** The country's name in the app's language; Photon itself knows only a few. */
function countryName(code: string | undefined, fallback: string | undefined, lang: string): string | undefined {
  try {
    return (code && new Intl.DisplayNames([lang], { type: "region" }).of(code)) || fallback;
  } catch {
    return fallback;
  }
}

function photonToPlace(f: PhotonFeature, lang: string): PlaceResult {
  const p = f.properties;
  const [lng, lat] = f.geometry.coordinates;
  const street = [p.street, p.housenumber].filter(Boolean).join(" ");
  // Without a street the district says where in the city it is.
  const parts = [street || p.district, p.city ?? p.district].filter((x) => x && x !== p.name);
  const address = [...new Set(parts), countryName(p.countrycode, p.country, lang)].filter(Boolean).join(", ");
  return {
    placeId: `osm:${OSM_TYPE[p.osm_type ?? ""] ?? "node"}/${p.osm_id ?? 0}`,
    name: p.name ?? (street || p.city || "Unnamed place"),
    address: address || undefined,
    lat,
    lng,
    primaryType: p.osm_value,
    types: [p.osm_key, p.osm_value].filter(Boolean) as string[],
    googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
  };
}

async function photonIn(names: "default" | "en", query: string, limit: number, bias?: SearchBias, onlyInBox = false, tag?: string): Promise<PhotonFeature[]> {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", query);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("lang", names);
  if (tag) url.searchParams.set("osm_tag", tag);
  if (bias) {
    url.searchParams.set("lat", String(bias.lat));
    url.searchParams.set("lon", String(bias.lng));
  }
  if (onlyInBox && bias?.box) {
    const [south, west, north, east] = bias.box;
    url.searchParams.set("bbox", [west, south, east, north].join(","));
  }
  return (await getJson<{ features?: PhotonFeature[] }>(url.toString())).features ?? [];
}

/** Letters of an alphabet the app's languages don't use (Thai, Greek, Arabic…). */
const FOREIGN = /(?!\p{Script=Latin})\p{L}/u;

/** By the names on the signs there ("Torre de Belém"), as Google has them; in English where few could read those. */
async function photon(query: string, limit: number, lang: string, bias?: SearchBias, onlyInBox = false, tag?: string): Promise<PhotonFeature[]> {
  if (lang === "en") return photonIn("en", query, limit, bias, onlyInBox, tag);
  const found = await photonIn("default", query, limit, bias, onlyInBox, tag);
  const readable = found.every(({ properties: p }) => ![p.name, p.street, p.city].some((x) => x && FOREIGN.test(x)));
  return readable ? found : photonIn("en", query, limit, bias, onlyInBox, tag);
}

/** Streets named after a sight come before the sight itself; they are rarely what one looks for. */
const isRoad = (p: PlaceResult) => p.types?.[0] === "highway";

/** Places by name: in the trip's region first, when it is known. */
async function byName(query: string, opts: SearchOptions): Promise<PlaceResult[]> {
  const limit = opts.maxResults ?? 8;
  const lang = opts.lang ?? "en";
  const near = opts.bias?.box ? await photon(query, limit, lang, opts.bias, true) : [];
  const found = near.length ? near : await photon(query, limit, lang, opts.bias);
  const seen = new Set<string>();
  const places = found
    .map((f) => photonToPlace(f, lang))
    // A square mapped in three parts reads the same three times.
    .filter((p) => !seen.has(`${p.name}|${p.address}`) && !!seen.add(`${p.name}|${p.address}`));
  return [...places.filter((p) => !isRoad(p)), ...places.filter(isRoad)];
}

/**
 * Quick enough to ask while one types. Only what is within reach of the trip: a namesake at the other
 * end of the world is noise here, and the full search still finds it.
 */
export async function osmSuggest(query: string, opts: SearchOptions = {}): Promise<PlaceResult[]> {
  const { bias } = opts;
  if (opts.anywhere) {
    const airports = await airportsFor(query, opts);
    if (airports.length) return airports;
    const places = await byName(query, { ...opts, bias: bias && { lat: bias.lat, lng: bias.lng } });
    // "Fiumicino" typed for a journey is more likely the airport than the town.
    return [...places.filter(isAirport), ...places.filter((p) => !isAirport(p))];
  }
  const near = (p: PlaceResult) => !bias || inBox(bias, p) || haversineM(bias, p) <= (bias.reachM ?? SUGGEST_REACH_M);
  const airports = AIRPORT_WORD.test(query) ? (await airportsFor(query, opts)).filter(near) : [];
  return airports.length ? airports : (await byName(query, opts)).filter(near);
}

const isAirport = (p: PlaceResult) => p.types?.[1] === "aerodrome";

function inBox({ box }: SearchBias, p: LatLng): boolean {
  return !!box && p.lat >= box[0] && p.lat <= box[2] && p.lng >= box[1] && p.lng <= box[3];
}

/** "lotnisko Fiumicino": the map has it under its name in Italian, so only the rest is looked for. */
const AIRPORT_WORD = /(^|\s)(lotnisk\p{L}*|port lotniczy|airport|aeropuerto|aeroporto|aéroport|flughafen)(?=\s|$)/iu;

/** Airports by the code on the ticket, or by name when the query says it is an airport; none when it does not. */
async function airportsFor(query: string, opts: SearchOptions): Promise<PlaceResult[]> {
  const name = query.replace(AIRPORT_WORD, " ").trim();
  // The map does not know airports by their codes, and offers villages that sound alike.
  if (AIRPORT_CODE.test(name)) {
    const byCode = await airportsByCode(name, opts.lang).catch(() => []);
    if (byCode.length) return byCode;
  }
  if (name === query.trim() || name.length < 2) return [];
  const lang = opts.lang ?? "en";
  const found = await photon(name, opts.maxResults ?? 8, lang, opts.bias, false, "aeroway:aerodrome");
  return found.map((f) => photonToPlace(f, lang));
}

/** "WAW", as on the ticket. */
const AIRPORT_CODE = /^[A-Z]{3}$/;

/** The airport with a IATA code, from Wikidata. */
async function airportsByCode(code: string, lang = "en"): Promise<PlaceResult[]> {
  const url = new URL("https://query.wikidata.org/sparql");
  url.searchParams.set("format", "json");
  url.searchParams.set(
    "query",
    `SELECT ?a ?aLabel ?c ?cc WHERE { ?a wdt:P238 "${code}"; wdt:P625 ?c. OPTIONAL { ?a wdt:P17/wdt:P297 ?cc } SERVICE wikibase:label { bd:serviceParam wikibase:language "${lang === "en" ? "en" : `${lang},en`}" } } LIMIT 3`,
  );
  type Row = Record<"a" | "aLabel" | "c" | "cc", { value: string } | undefined>;
  const { results } = await getJson<{ results: { bindings: Row[] } }>(url.toString());
  const seen = new Set<string>();
  return results.bindings.flatMap(({ a, aLabel, c, cc }) => {
    const [, lng, lat] = c?.value.match(/^Point\(([-\d.]+) ([-\d.]+)\)$/) ?? [];
    if (!a || !lat || seen.has(a.value)) return [];
    seen.add(a.value);
    return [
      {
        placeId: `wikidata:${a.value.split("/").pop()}`,
        name: `${aLabel?.value ?? code} (${code})`,
        address: countryName(cc?.value, undefined, lang),
        lat: Number(lat),
        lng: Number(lng),
        primaryType: "airport",
        types: ["airport"],
        googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      },
    ];
  });
}

/** Sights by the names people use, which the map may not have: "Nuraghe Barumini" is mapped as "Su Nuraxi". */
async function wikipediaSearch(query: string, bias?: SearchBias): Promise<PlaceResult[]> {
  const url = new URL("https://en.wikipedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: query,
    gsrlimit: "5",
    prop: "coordinates",
    format: "json",
    origin: "*",
  }).toString();
  type Page = { pageid: number; index: number; title: string; coordinates?: { lat: number; lon: number }[] };
  const data = await getJson<{ query?: { pages?: Record<string, Page> } }>(url.toString());
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
  return Object.values(data.query?.pages ?? {})
    .sort((a, b) => a.index - b.index)
    .filter((p) => p.coordinates?.[0] && words.some((w) => p.title.toLowerCase().includes(w)))
    .map((p) => ({ page: p, lat: p.coordinates![0].lat, lng: p.coordinates![0].lon }))
    .filter((p) => !bias || haversineM(bias, p) < WIKI_NEAR_M)
    .slice(0, 2)
    .map(({ page, lat, lng }) => ({
      placeId: `wiki:${page.pageid}`,
      name: page.title,
      address: "Wikipedia",
      lat,
      lng,
      primaryType: "landmark",
      types: ["landmark"],
      websiteUri: `https://en.wikipedia.org/?curid=${page.pageid}`,
      googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
    }));
}
/** An article about somewhere else in the world is not a place for this trip. */
const WIKI_NEAR_M = 500_000;

export async function osmSearch(query: string, opts: SearchOptions = {}): Promise<PlaceResult[]> {
  const airports = await airportsFor(query, opts);
  if (airports.length) return airports;
  const [places, sights] = await Promise.all([byName(query, opts), wikipediaSearch(query, opts.bias).catch(() => [])]);
  // Already on the map under the same name: once is enough.
  const extra = sights.filter((w) => !places.some((p) => haversineM(p, w) < 300 && !isRoad(p)));
  const roads = places.findIndex(isRoad);
  const at = roads < 0 ? places.length : roads;
  // After the map's own places, before the streets.
  return [...places.slice(0, at), ...extra, ...places.slice(at)].slice(0, opts.maxResults ?? 8);
}

const AREA_KINDS = new Set(["boundary", "place", "natural", "water", "waterway", "leisure"]);

/** The region a trip goes to ("Sardinia"), to look for places there before the first card has one. */
export async function osmArea(query: string): Promise<DestinationArea | undefined> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.search = new URLSearchParams({ q: query, format: "jsonv2", limit: "3" }).toString();
  type Hit = { lat: string; lon: string; name?: string; category?: string; addresstype?: string; boundingbox?: string[] };
  // Regions, towns, islands, seas; a shop that happens to be called the same is not where the trip goes.
  const hits = (await getJson<Hit[]>(url.toString())).filter((h) => !h.category || AREA_KINDS.has(h.category));
  const [hit] = hits;
  if (!hit) return undefined;
  // Kraków is on the map twice: as a district with a city's rights and as the city.
  const city = hits.some((h) => h.name === hit.name && (h.addresstype === "city" || h.addresstype === "town"));
  const [south, north, west, east] = (hit.boundingbox ?? []).map(Number);
  const box = [south, west, north, east] as [number, number, number, number];
  return { lat: Number(hit.lat), lng: Number(hit.lon), ...(box.every(Number.isFinite) ? { box } : {}), ...(city ? { city } : {}) };
}

// ---------- Nearby (Overpass) ----------

/** Overpass tag filters per category the MCP tools / UI can ask for. */
export const OSM_CATEGORIES: Record<string, string[]> = {
  sights: ['["tourism"~"^(attraction|viewpoint|museum|gallery|artwork|zoo|aquarium|theme_park)$"]', '["historic"]'],
  nature: ['["natural"~"^(beach|peak|cave_entrance|cliff|bay|spring|waterfall)$"]', '["leisure"~"^(park|nature_reserve)$"]', '["waterway"="waterfall"]'],
  beaches: ['["natural"="beach"]'],
  viewpoints: ['["tourism"="viewpoint"]'],
  museums: ['["tourism"~"^(museum|gallery)$"]'],
  food: ['["amenity"~"^(restaurant|cafe|bar|pub|ice_cream)$"]'],
  diving: ['["sport"="scuba_diving"]', '["shop"="scuba_diving"]', '["amenity"="dive_centre"]'],
};

interface OverpassElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/**
 * What a place says about itself. In the app (`lang`) only in the reader's language: a plain
 * `description` is written in the local one. Claude (no `lang`) reads any.
 */
function aboutPlace(t: Record<string, string>, lang?: Lang): string | undefined {
  const own = lang && t[`description:${lang}`];
  if (own) return own;
  if (t.description && (!lang || lang === "en")) return t.description;
  if (!t.wikipedia) return undefined;
  return `Wikipedia: ${lang ? t.wikipedia.replace(/^[a-z-]+:/, "") : t.wikipedia}`;
}

function overpassToPlace(e: OverpassElement, lang?: Lang): PlaceResult | undefined {
  const t = e.tags ?? {};
  const lat = e.lat ?? e.center?.lat;
  const lng = e.lon ?? e.center?.lon;
  const name = (lang && t[`name:${lang}`]) ?? t["name:en"] ?? t.name;
  if (lat == null || lng == null || !name) return undefined;
  const kind = t.tourism ?? t.historic ?? t.natural ?? t.leisure ?? t.amenity ?? t.sport ?? t.shop;
  const address = [t["addr:street"], t["addr:housenumber"], t["addr:city"]].filter(Boolean).join(" ");
  return {
    placeId: `osm:${e.type}/${e.id}`,
    name,
    address: address || undefined,
    lat,
    lng,
    primaryType: kind,
    types: kind ? [kind] : [],
    weekdayHours: t.opening_hours ? [t.opening_hours] : undefined,
    websiteUri: t.website ?? t["contact:website"],
    googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
    editorialSummary: aboutPlace(t, lang),
  };
}

/** Rough notability: Wikipedia/Wikidata links and rich tagging rank higher. */
function notability(e: OverpassElement): number {
  const t = e.tags ?? {};
  return (t.wikipedia ? 3 : 0) + (t.wikidata ? 2 : 0) + (t.website ? 1 : 0) + (t.opening_hours ? 0.5 : 0) + (t.image ? 0.5 : 0);
}

interface WikiGeo {
  pageid: number;
  title: string;
  lat: number;
  lon: number;
  dist: number;
}

/**
 * Fallback when every Overpass server is busy: Wikipedia's geosearch lists notable places
 * (anything with an article) around a point. Only useful for sights, not for food or diving.
 */
async function wikipediaNearby(center: LatLng, radiusM: number, max: number): Promise<PlaceResult[]> {
  const url = new URL("https://en.wikipedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query",
    list: "geosearch",
    gscoord: `${center.lat}|${center.lng}`,
    gsradius: String(Math.min(Math.round(radiusM), 10_000)),
    gslimit: String(Math.min(max * 2, 50)),
    format: "json",
    origin: "*",
  }).toString();
  const data = await getJson<{ query?: { geosearch?: WikiGeo[] } }>(url.toString());
  return (data.query?.geosearch ?? []).slice(0, max).map((g) => ({
    placeId: `wiki:${g.pageid}`,
    name: g.title,
    lat: g.lat,
    lng: g.lon,
    primaryType: "landmark",
    types: ["landmark"],
    websiteUri: `https://en.wikipedia.org/?curid=${g.pageid}`,
    googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${g.lat},${g.lon}`,
    editorialSummary: "Has a Wikipedia article.",
  }));
}

export async function osmNearby(opts: {
  center: LatLng;
  radiusM: number;
  categories?: string[];
  maxResults?: number;
  lang?: Lang;
}): Promise<PlaceResult[]> {
  const cats = (opts.categories?.length ? opts.categories : ["sights", "nature"]).filter((c) => OSM_CATEGORIES[c]);
  const r = Math.min(opts.radiusM, 30_000);
  const filters = cats.flatMap((c) => OSM_CATEGORIES[c]);
  const around = `(around:${Math.round(r)},${opts.center.lat},${opts.center.lng})`;
  const query = `[out:json][timeout:25];(${filters.map((f) => `nwr${around}${f}["name"];`).join("")});out center tags 200;`;
  let data: { elements?: OverpassElement[] };
  try {
    data = await overpass(query);
  } catch (err) {
    const sightsOnly = cats.every((c) => ["sights", "museums", "viewpoints", "nature", "beaches"].includes(c));
    if (sightsOnly) return wikipediaNearby(opts.center, r, opts.maxResults ?? 20);
    throw err;
  }
  const seen = new Set<string>();
  return (data.elements ?? [])
    .sort((a, b) => notability(b) - notability(a))
    .map((e) => overpassToPlace(e, opts.lang))
    .filter((p): p is PlaceResult => !!p && !seen.has(p.name) && !!seen.add(p.name))
    .slice(0, opts.maxResults ?? 20);
}

/** Public Overpass instances are often busy; try the next one on failure. */
const OVERPASS_MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

/** On the phone someone is watching the spinner, so a server that does not answer is given up sooner. */
const OVERPASS_TIMEOUT_MS = typeof window === "undefined" ? 30_000 : 12_000;

async function overpass(query: string): Promise<{ elements?: OverpassElement[] }> {
  let lastError: unknown;
  for (const url of OVERPASS_MIRRORS) {
    try {
      const data = await getJson<{ elements?: OverpassElement[]; remark?: string }>(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(OVERPASS_TIMEOUT_MS),
      });
      // Overloaded servers answer 200 with a "runtime error" remark and no elements.
      if (data.remark && !data.elements?.length) throw new HttpError(503, data.remark);
      return data;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof HttpError ? new HttpError(503, "Nearby search (Overpass) is busy – try again shortly.", "busy") : lastError;
}

// ---------- Routing (OSRM, FOSSGIS servers) ----------

const OSRM_PROFILE: Partial<Record<RoutableMode, string>> = {
  DRIVE: "routed-car",
  TWO_WHEELER: "routed-car",
  BICYCLE: "routed-bike",
  WALK: "routed-foot",
};

function osrmBase(mode: RoutableMode): string {
  const profile = OSRM_PROFILE[mode];
  if (!profile) throw new HttpError(404, "Public-transport routing needs a Google Maps key; using an estimate.", "transitKey");
  return `https://routing.openstreetmap.de/${profile}`;
}

const coord = (p: LatLng) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`;

/** The public routing server asks for one request a second; a trip opened for the first time has many legs. */
const routeTurn = inTurn(1, 1100);

export function osmRoute(origin: LatLng, destination: LatLng, mode: RoutableMode): Promise<RouteOut> {
  return routeTurn(() => findRoute(origin, destination, mode));
}

async function findRoute(origin: LatLng, destination: LatLng, mode: RoutableMode): Promise<RouteOut> {
  const data = await getJson<{ code: string; routes?: { duration: number; distance: number; geometry: string }[] }>(
    `${osrmBase(mode)}/route/v1/driving/${coord(origin)};${coord(destination)}?overview=full&geometries=polyline`,
  );
  const route = data.routes?.[0];
  if (data.code !== "Ok" || !route) throw new HttpError(404, `No ${mode.toLowerCase()} route found between these places.`, "noRoute");
  return { durationSec: route.duration, distanceM: route.distance, polyline: route.geometry };
}

export async function osmMatrix(points: LatLng[], mode: RoutableMode): Promise<(number | null)[][]> {
  const data = await getJson<{ code: string; durations?: (number | null)[][] }>(
    `${osrmBase(mode)}/table/v1/driving/${points.map(coord).join(";")}?annotations=duration`,
  );
  if (data.code !== "Ok" || !data.durations) throw new HttpError(502, "Routing matrix unavailable.", "failed");
  return data.durations.map((row) => row.map((s) => (s == null ? null : s / 60)));
}

// ---------- Elevation (Open-Meteo) ----------

/** Elevations in metres, in the order of `points` (up to 100 at a time). */
export async function osmElevations(points: LatLng[]): Promise<number[]> {
  const latitude = points.map((p) => p.lat).join(",");
  const longitude = points.map((p) => p.lng).join(",");
  const data = await getJson<{ elevation?: number[] }>(
    `https://api.open-meteo.com/v1/elevation?latitude=${latitude}&longitude=${longitude}`,
  );
  if (data.elevation?.length !== points.length) throw new HttpError(502, "Elevation unavailable.", "failed");
  return data.elevation;
}

/** The IANA time zone at a point. */
export async function osmTimeZone({ lat, lng }: LatLng): Promise<string> {
  const data = await getJson<{ timezone?: string }>(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&timezone=auto&forecast_days=1`,
  );
  if (!data.timezone) throw new HttpError(502, "Time zone unavailable.", "failed");
  return data.timezone;
}
