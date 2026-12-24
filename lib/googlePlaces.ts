import type { SearchBias } from "./geo";
import type { OpeningPeriod } from "./types";
import type { PlaceResult } from "./server/google";

/** Google Places' text search as both the PC's server and the phone app ask it (the key goes in a header). */
export const PLACES_URL = "https://places.googleapis.com/v1";

export const PLACE_FIELDS = [
  "id",
  "displayName",
  "formattedAddress",
  "location",
  "rating",
  "userRatingCount",
  "types",
  "primaryType",
  "regularOpeningHours",
  "googleMapsUri",
  "websiteUri",
  "editorialSummary",
];

export interface RawPlace {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  types?: string[];
  primaryType?: string;
  regularOpeningHours?: { periods?: OpeningPeriod[]; weekdayDescriptions?: string[] };
  googleMapsUri?: string;
  websiteUri?: string;
  editorialSummary?: { text: string };
}

export function toPlace(p: RawPlace): PlaceResult {
  return {
    placeId: p.id,
    name: p.displayName?.text ?? "Unnamed place",
    address: p.formattedAddress,
    lat: p.location?.latitude ?? 0,
    lng: p.location?.longitude ?? 0,
    rating: p.rating,
    userRatingCount: p.userRatingCount,
    primaryType: p.primaryType,
    types: p.types,
    openingPeriods: p.regularOpeningHours?.periods,
    weekdayHours: p.regularOpeningHours?.weekdayDescriptions,
    googleMapsUri: p.googleMapsUri,
    websiteUri: p.websiteUri,
    editorialSummary: p.editorialSummary?.text,
  };
}

export interface SearchOptions {
  bias?: SearchBias;
  radiusM?: number;
  maxResults?: number;
  /** The language of names and addresses. */
  lang?: string;
  /** Suggestions from all over the world: a journey starts or ends far from the trip. */
  anywhere?: boolean;
}

/** The body of a `places:searchText` request. */
export function textSearchBody(query: string, { bias, radiusM, maxResults, lang }: SearchOptions): Record<string, unknown> {
  const body: Record<string, unknown> = { textQuery: query, pageSize: maxResults ?? 10 };
  if (lang) body.languageCode = lang;
  if (bias?.box) {
    const [south, west, north, east] = bias.box;
    body.locationBias = { rectangle: { low: { latitude: south, longitude: west }, high: { latitude: north, longitude: east } } };
  } else if (bias) {
    body.locationBias = {
      circle: { center: { latitude: bias.lat, longitude: bias.lng }, radius: Math.min(radiusM ?? 30_000, 50_000) },
    };
  }
  return body;
}
