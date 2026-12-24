import type { DayForecast, ForecastPoint } from "./forecast";
import { FORECAST_DAYS } from "./forecast";
import { HttpError } from "./server/errors";

type Values = (number | null)[];
interface Daily {
  time: string[];
  weather_code: Values;
  temperature_2m_max: Values;
  temperature_2m_min: Values;
  precipitation_sum: Values;
  precipitation_probability_max: Values;
  wind_speed_10m_max: Values;
}

/** Open-Meteo: free, no key. Only rounded coordinates are sent. */
function url(host: string, path: string, at: ForecastPoint, daily: string): string {
  const params = new URLSearchParams({
    latitude: String(at.lat),
    longitude: String(at.lng),
    daily,
    timezone: "auto",
    forecast_days: String(FORECAST_DAYS),
  });
  return `https://${host}/v1/${path}?${params}`;
}

async function daily<T>(address: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(address, { signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new HttpError(503, "The forecast is unavailable (offline?).", "offline");
  }
  if (!res.ok) throw new HttpError(502, `The forecast is unavailable (${res.status}).`, "failed");
  const data = (await res.json()) as { daily?: T };
  if (!data.daily) throw new HttpError(502, "The forecast came back empty.", "failed");
  return data.daily;
}

/** Days without a temperature (beyond what the model covers) are left out. */
export function toForecast(d: Daily, waves?: { time: string[]; wave_height_max: Values }): DayForecast[] {
  return d.time.flatMap((date, i) => {
    const high = d.temperature_2m_max[i];
    const low = d.temperature_2m_min[i];
    if (high == null || low == null) return [];
    const rainPct = d.precipitation_probability_max[i];
    const waveM = waves?.wave_height_max[waves.time.indexOf(date)];
    return [
      {
        date,
        code: d.weather_code[i] ?? 0,
        highC: Math.round(high),
        lowC: Math.round(low),
        rainMm: d.precipitation_sum[i] ?? 0,
        ...(rainPct != null ? { rainPct } : {}),
        windKmh: Math.round(d.wind_speed_10m_max[i] ?? 0),
        ...(waveM != null ? { waveM } : {}),
      },
    ];
  });
}

export async function fetchForecast(at: ForecastPoint): Promise<DayForecast[]> {
  const [weather, waves] = await Promise.all([
    daily<Daily>(
      url(
        "api.open-meteo.com",
        "forecast",
        at,
        "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max",
      ),
    ),
    // A dive site inland (a cenote, a lake) has no waves: the day's weather still shows.
    at.sea
      ? daily<{ time: string[]; wave_height_max: Values }>(url("marine-api.open-meteo.com", "marine", at, "wave_height_max")).catch(() => undefined)
      : undefined,
  ]);
  return toForecast(weather, waves);
}
