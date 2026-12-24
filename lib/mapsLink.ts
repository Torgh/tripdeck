import { parseCoordinates } from "./geo";
import type { LatLng } from "./types";

/** What a Google Maps link points at: coordinates, the name of a place, or both. */
export interface MapsLinkPlace {
  point?: LatLng;
  name?: string;
}

const SHORT_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);
const GOOGLE_HOST = /^((www|maps|consent)\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/;
const MAX_HOPS = 5;

function httpsUrl(text: string): URL | undefined {
  try {
    const url = new URL(text.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url : undefined;
  } catch {
    return undefined;
  }
}

/** The link Maps' Share button gives: it says where it leads only once it is followed. */
export function isShortMapsLink(text: string): boolean {
  const url = httpsUrl(text);
  if (!url || !SHORT_HOSTS.has(url.hostname)) return false;
  return url.hostname === "maps.app.goo.gl" || url.pathname.startsWith("/maps");
}

/** Reads a full Google Maps address, e.g. ".../maps/place/Su+Nuraxi/@39.7,8.99,17z" or "...?q=Su+Nuraxi". */
export function readMapsUrl(link: string): MapsLinkPlace | undefined {
  const url = httpsUrl(link);
  if (!url || !GOOGLE_HOST.test(url.hostname)) return undefined;
  // The cookie question comes first in the EU; the map's own address is inside.
  const onward = url.searchParams.get("continue");
  if (url.hostname.startsWith("consent.") && onward) return readMapsUrl(onward);
  const point = parseCoordinates(link);
  const inPath = /\/maps\/(?:place|search)\/([^/@]+)/.exec(url.pathname)?.[1];
  const asked = url.searchParams.get("q") ?? url.searchParams.get("query") ?? undefined;
  let name = inPath?.replace(/\+/g, " ") ?? asked;
  try {
    name = name && decodeURIComponent(name);
  } catch {
    // A stray "%": read as it is.
  }
  name = name?.trim();
  // "39.70583, 8.99055" is a dropped pin, not a name.
  if (!name || parseCoordinates(name) || /^\d+°/.test(name)) return point ? { point } : undefined;
  return { point, name };
}

/**
 * Follows a short link one redirect at a time; `next` returns where `url` leads. Only Google's own
 * addresses are asked, so a pasted link can't make TripDeck call anything else.
 */
export async function followMapsLink(link: string, next: (url: string) => Promise<string | undefined>): Promise<MapsLinkPlace | undefined> {
  let at = link.trim();
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const place = readMapsUrl(at);
    if (place) return place;
    const url = httpsUrl(at);
    if (!url || !(isShortMapsLink(at) || GOOGLE_HOST.test(url.hostname))) return undefined;
    url.protocol = "https:";
    const to = await next(url.toString());
    if (!to) return undefined;
    at = new URL(to, url).toString();
  }
  return undefined;
}
