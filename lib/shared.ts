import { parseCoordinates } from "./geo";
import { isShortMapsLink } from "./mapsLink";
import type { LatLng } from "./types";

/** What a text shared from another app says: a place from Google Maps, a link, or just some words. */
export interface SharedText {
  /** A name for a new card. */
  title: string;
  /** What to look the place up by: its name and address. */
  query: string;
  /** When the link says where it is; Maps' short links don't. */
  point?: LatLng;
  /** Maps' short link, to be followed to the place. */
  mapsLink?: string;
  /** The words and links to keep in the card's notes; empty when the title says it all. */
  notes: string;
}

const LINK = /https?:\/\/\S+/g;
const MAPS_LINK = /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.|(www\.)?google\.[a-z.]+\/maps)/i;
const MAX_TITLE = 120;

export function parseSharedText(text = "", subject = ""): SharedText {
  const links = text.match(LINK) ?? [];
  const lines = text
    .replace(LINK, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const title = (subject.trim() || lines[0] || "").slice(0, MAX_TITLE);
  const fromMaps = links.some((l) => MAPS_LINK.test(l));
  // Maps: the name, then the address, then the link. Anything longer is not a place to search for.
  const query = (lines[0]?.startsWith(title) ? lines : [title, ...lines]).join(", ");
  return {
    title,
    query: fromMaps || query.length <= MAX_TITLE ? query.slice(0, 200) : title,
    point: links.map(parseCoordinates).find(Boolean),
    mapsLink: links.find(isShortMapsLink),
    // A place found on the map keeps its own link; other links and longer texts are worth keeping.
    notes: fromMaps ? "" : lines.join("\n") === title ? links.join("\n") : text.trim(),
  };
}
