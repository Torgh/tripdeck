"use client";

import { forecastAlert, weatherIcon, type DayForecast } from "@/lib/forecast";
import { firstDayAhead, tripDayTitle } from "@/lib/itinerary";
import { planB, swappedDays } from "@/lib/planB";
import { useStore } from "@/lib/store";
import { formatDecimal } from "@/lib/time";
import type { DayTimeline } from "@/lib/timeline";
import { itemIcon, type Day, type Item, type Trip } from "@/lib/types";
import { undoable } from "@/lib/undo";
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

/** A warning when the forecast and what is planned that day don't go together, and what to do instead. */
export function WeatherAlert({ trip, day, timelines, forecasts }: { trip: Trip; day: Day; timelines: DayTimeline[]; forecasts: Map<string, DayForecast> }) {
  const f = forecasts.get(day.id);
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
      <Instead trip={trip} day={day} timelines={timelines} forecasts={forecasts} />
    </div>
  );
}

/** A better day to change places with, or ideas nearby the weather does not spoil. */
function Instead({ trip, day, timelines, forecasts }: { trip: Trip; day: Day; timelines: DayTimeline[]; forecasts: Map<string, DayForecast> }) {
  const t = useT();
  const lang = useLang();
  const setContainers = useStore((s) => s.setContainers);
  const moveItem = useStore((s) => s.moveItem);
  const index = trip.days.indexOf(day);
  const plan = planB(trip, timelines, index, forecasts, firstDayAhead(trip, new Date()));
  if (!plan) return null;
  const { swap, ideas, booked } = plan;
  if (!swap && !ideas.length) return booked ? <> {t("forecast.booked")}</> : null;
  return (
    <>
      {booked && <> {t("forecast.booked")}</>}
      <div className="plan-b">
        <strong>{t("forecast.planB")}</strong>
        {swap && (
          <button
            type="button"
            className="btn small"
            onClick={() =>
              undoable(trip.id, t("forecast.swapped", { a: index + 1, b: swap.dayIndex + 1 }), () => setContainers(trip.id, swappedDays(trip, index, swap.dayIndex)))
            }
          >
            <span aria-hidden>{weatherIcon(swap.forecast.code)}</span> {t("forecast.swap", { day: tripDayTitle({ startDate: trip.startDate }, swap.dayIndex, lang) })}
          </button>
        )}
        {ideas.map(({ item }) => (
          <button key={item.id} type="button" className="btn small" onClick={() => undoable(trip.id, t("undo.moved", { title: item.title }), () => moveItem(trip.id, item.id, day.id))}>
            + {itemIcon(item)} {item.title}
          </button>
        ))}
      </div>
    </>
  );
}
