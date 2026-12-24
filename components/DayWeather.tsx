"use client";

import { forecastAlert, weatherIcon, type DayForecast } from "@/lib/forecast";
import { formatDecimal } from "@/lib/time";
import type { Day, Item, Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";

/** The day's forecast in one line of its header: "🌦️ 17°/13° 💧 48% 🌊 1.3 m". */
export function DayWeather({ forecast: f }: { forecast?: DayForecast }) {
  const t = useT();
  const lang = useLang();
  if (!f) return null;
  return (
    <span className="day-weather" title={t("forecast.title", { rain: Math.round(f.rainMm), wind: f.windKmh })}>
      <span aria-hidden>{weatherIcon(f.code)}</span> {f.highC}°/{f.lowC}°
      {f.rainPct != null && f.rainPct >= 20 && <> 💧 {f.rainPct}%</>}
      {f.waveM != null && <> 🌊 {formatDecimal(f.waveM, lang)} m</>}
    </span>
  );
}

/** A warning when the forecast and what is planned that day don't go together. */
export function WeatherAlert({ trip, day, forecast: f }: { trip: Trip; day: Day; forecast?: DayForecast }) {
  const t = useT();
  const lang = useLang();
  const items = day.itemIds.map((id) => trip.items[id]).filter((i): i is Item => !!i);
  const alert = f && forecastAlert(items, f);
  if (!alert) return null;
  return (
    <div className="weather-alert small">
      {weatherIcon(f.code)}{" "}
      {alert === "sea"
        ? t("forecast.sea", { sea: [f.waveM != null && t("forecast.waves", { m: formatDecimal(f.waveM, lang) }), t("forecast.wind", { n: f.windKmh })].filter(Boolean).join(", ") })
        : t(`forecast.${alert}`, { mm: Math.round(f.rainMm) })}
    </div>
  );
}
