"use client";

import { useEffect, useMemo, useState } from "react";
import { postJSON } from "./api";
import { forecastPoints, pointKey, type DayForecast, type ForecastPoint } from "./forecast";
import type { Trip } from "./types";

/** Forecasts are renewed a few times a day; asking more often brings nothing new. */
const FRESH_MS = 3 * 60 * 60_000;
/** Offline the last one still shows, until it is too old to plan by. */
const KEEP_MS = 3 * 24 * 60 * 60_000;
const KEY = "tripdeck.forecast";

type Saved = Record<string, { at: number; days: DayForecast[] }>;

function read(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Saved;
    return Object.fromEntries(Object.entries(saved).filter(([, s]) => Date.now() - s.at < KEEP_MS));
  } catch {
    return {};
  }
}

/** The forecast for each coming day of the trip, by day id: only days it reaches (about two weeks ahead). */
export function useForecast(trip: Trip | undefined, now: Date): Map<string, DayForecast> {
  const points = useMemo(() => (trip ? forecastPoints(trip, now) : []), [trip, now]);
  // Changes only when a place or the day does, not on every edit of the trip.
  const wanted = JSON.stringify([...new Map(points.map((p) => [pointKey(p.at), p.at])).values()]);
  const [saved, setSaved] = useState<Saved>({});

  useEffect(() => {
    const ask = JSON.parse(wanted) as ForecastPoint[];
    if (!ask.length) return;
    const controller = new AbortController();
    const have = read();
    const stale = ask.filter((p) => !(Date.now() - (have[pointKey(p)]?.at ?? 0) < FRESH_MS));
    const fetched = stale.length
      ? postJSON<{ forecasts: DayForecast[][] }>("/api/forecast", { points: stale }, controller.signal)
          .then(({ forecasts }) => {
            const next = { ...read(), ...Object.fromEntries(stale.map((p, i) => [pointKey(p), { at: Date.now(), days: forecasts[i] }])) };
            try {
              localStorage.setItem(KEY, JSON.stringify(next));
            } catch {
              // Only costs the offline copy.
            }
            return next;
          })
          // Offline or the service is down: what was saved stays.
          .catch(() => have)
      : Promise.resolve(have);
    void Promise.race([fetched, Promise.resolve(have)]).then((s) => !controller.signal.aborted && setSaved(s));
    void fetched.then((s) => !controller.signal.aborted && setSaved(s));
    return () => controller.abort();
  }, [wanted]);

  return useMemo(() => {
    const out = new Map<string, DayForecast>();
    for (const { dayId, date, at } of points) {
      const day = saved[pointKey(at)]?.days.find((d) => d.date === date);
      if (day) out.set(dayId, day);
    }
    return out;
  }, [points, saved]);
}
