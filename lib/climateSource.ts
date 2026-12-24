import { monthlyClimate, type DailyWeather, type MonthClimate } from "./climate";
import { HttpError } from "./server/errors";
import type { LatLng } from "./types";

/** Ten full years of observations: enough for typical months, small enough to fetch quickly. */
const YEARS = 10;

/** Open-Meteo's historical weather (ERA5 reanalysis): free, no key. Only the coordinates are sent. */
export function climateUrl(at: LatLng, lastYear = new Date().getUTCFullYear() - 1): string {
  const params = new URLSearchParams({
    latitude: at.lat.toFixed(2),
    longitude: at.lng.toFixed(2),
    start_date: `${lastYear - YEARS + 1}-01-01`,
    end_date: `${lastYear}-12-31`,
    daily: "temperature_2m_max,temperature_2m_min,precipitation_sum",
    timezone: "GMT",
  });
  return `https://archive-api.open-meteo.com/v1/archive?${params}`;
}

/** The typical weather month by month at `climateUrl(at)`, asked from Open-Meteo each time. */
export async function fetchClimate(url: string): Promise<MonthClimate[]> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new HttpError(503, "Climate data is unavailable (offline?).", "offline");
  }
  if (!res.ok) throw new HttpError(502, `Climate data is unavailable (${res.status}).`, "failed");
  const { daily } = (await res.json()) as { daily?: DailyWeather };
  if (!daily?.time?.length) throw new HttpError(502, "Climate data came back empty.", "failed");
  return monthlyClimate(daily);
}
