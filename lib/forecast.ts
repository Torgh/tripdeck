import { localIsoDate } from "./itinerary";
import { nightsOf } from "./stays";
import { dayDate, daysBetween, isoDate } from "./time";
import { leavesFrom, type Item, type LatLng, type Trip } from "./types";

/** Open-Meteo forecasts at most this many days, today included. */
export const FORECAST_DAYS = 16;
/** A dated trip can be long, but only the days within the forecast are asked about, two places a day at most. */
export const MAX_POINTS = FORECAST_DAYS * 2;

/** The weather forecast for one place on one day. */
export interface DayForecast {
  /** "YYYY-MM-DD", in the place's own time zone. */
  date: string;
  /** WMO weather code. */
  code: number;
  highC: number;
  lowC: number;
  rainMm: number;
  /** Chance of rain, %; missing far ahead. */
  rainPct?: number;
  windKmh: number;
  /** Highest waves, m: only at sea, and only for about ten days ahead. */
  waveM?: number;
}

/** A place to ask about; `sea`: its waves too. */
export interface ForecastPoint extends LatLng {
  sea?: boolean;
}

// About a kilometre: enough for the weather, and not the hotel's exact address.
const round = (n: number) => Math.round(n * 100) / 100;

const located = (item: Item | undefined): item is Item & { location: LatLng } => !!item?.location;

/** Where a day is spent: its first place that is no journey, else where a journey arrives (not the one home), else the stay. */
function placeOfDay(trip: Trip, dayIndex: number): LatLng | undefined {
  const items = trip.days[dayIndex].itemIds.map((id) => trip.items[id]).filter((i): i is Item => !!i);
  const place = items.find((i) => i.type !== "transport" && i.type !== "rental" && located(i));
  if (place) return place.location;
  const arrival = [...items].reverse().find((i) => i.transport?.toLocation);
  const goingHome = dayIndex > 0 && dayIndex === trip.days.length - 1;
  if (arrival && !goingHome) return leavesFrom(arrival);
  const nights = nightsOf(trip);
  for (const night of [nights[dayIndex], nights[dayIndex - 1]]) if (night?.kind === "stay" && night.stay.location) return night.stay.location;
  return items.find(located)?.location;
}

/** What to ask for each day of the trip the forecast reaches: the day's place, or its dive site with the waves. */
export function forecastPoints(trip: Trip, now: Date): { dayId: string; date: string; at: ForecastPoint }[] {
  if (!trip.startDate) return [];
  const today = localIsoDate(now);
  return trip.days.flatMap((day, i) => {
    const date = isoDate(dayDate(trip.startDate!, i));
    const ahead = daysBetween(today, date);
    if (ahead < 0 || ahead >= FORECAST_DAYS) return [];
    const dive = day.itemIds.map((id) => trip.items[id]).find((item) => item?.type === "dive" && (item.dive?.siteLocation || located(item)));
    // The sea at the dive site, which may be an hour by boat from the dive centre.
    const at = dive?.dive?.siteLocation ?? dive?.location ?? placeOfDay(trip, i);
    return at ? [{ dayId: day.id, date, at: { lat: round(at.lat), lng: round(at.lng), ...(dive ? { sea: true } : {}) } }] : [];
  });
}

export const pointKey = (p: ForecastPoint) => `${p.lat},${p.lng}${p.sea ? ",sea" : ""}`;

/** Something in the forecast that a day's plan may not survive. */
export type ForecastAlert = "storm" | "rain" | "sea";

/** Heavy rain, and likely enough to plan around. */
const HEAVY_RAIN_MM = 10;
const LIKELY_PCT = 60;
/** Small dive boats often stay in from about here; the dive centre decides. */
const ROUGH_WAVE_M = 1.5;
const STRONG_WIND_KMH = 40;

export function forecastAlert(items: Pick<Item, "type" | "transport">[], f: DayForecast): ForecastAlert | undefined {
  const atSea = items.some((i) => i.type === "dive" || i.transport?.kind === "ferry" || i.transport?.kind === "boat");
  const outdoors = atSea || items.some((i) => i.type === "place" || i.type === "activity");
  if (atSea && ((f.waveM ?? 0) >= ROUGH_WAVE_M || f.windKmh >= STRONG_WIND_KMH)) return "sea";
  if (outdoors && f.code >= 95) return "storm";
  if (outdoors && f.rainMm >= HEAVY_RAIN_MM && (f.rainPct ?? 100) >= LIKELY_PCT) return "rain";
  return undefined;
}

/** WMO weather codes in the few pictures that matter for a day out. */
export function weatherIcon(code: number): string {
  if (code >= 95) return "⛈️";
  if (code >= 85 || (code >= 71 && code <= 77)) return "🌨️";
  if (code >= 80) return "🌦️";
  if (code >= 61) return "🌧️";
  if (code >= 51) return "🌦️";
  if (code >= 45) return "🌫️";
  if (code === 3) return "☁️";
  if (code >= 1) return "🌤️";
  return "☀️";
}
