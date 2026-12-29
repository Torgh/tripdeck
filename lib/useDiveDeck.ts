"use client";

import { useEffect, useMemo } from "react";
import { postJSON } from "./api";
import { useConfig } from "./config";
import { applyDiveDeck, diveDeckPlan, type DiveDeckTrip } from "./diveDeck";
import { useStore } from "./store";
import { touch } from "./tripOps";
import type { Trip } from "./types";
import { readLang } from "./useLang";

/** While the trip is open, DiveDeck is asked this often; and whenever one comes back to the page. */
const EVERY_MS = 60_000;
const NOT_BEFORE_MS = 10_000;
/** After a change to the dives: once the plan has settled, not on every step of it. */
const SETTLED_MS = 20_000;
const SENT = "tripdeck.divedeck.sent";

function sentPlans(): Record<string, string> {
  try {
    return (JSON.parse(localStorage.getItem(SENT) ?? "{}") as Record<string, string>) ?? {};
  } catch {
    return {};
  }
}

/** One round with DiveDeck. Quiet when it does not run: TripDeck lacks nothing without it. */
async function exchange(tripId: string): Promise<void> {
  const trip = useStore.getState().trips[tripId];
  if (!trip) return;
  const plan = diveDeckPlan(trip);
  if (!plan) return;
  const text = JSON.stringify(plan);
  const profiles = Object.values(trip.items).flatMap((i) => (i.dive?.log ?? []).flatMap((d) => (d.id && d.profile ? [d.id] : [])));
  const answer = await postJSON<{ trip: DiveDeckTrip | null; sent?: boolean }>(`/api/divedeck/${encodeURIComponent(tripId)}`, {
    profiles,
    lang: readLang(),
    ...(sentPlans()[tripId] === text ? {} : { plan }),
  });
  if (answer.sent) {
    try {
      localStorage.setItem(SENT, JSON.stringify({ ...sentPlans(), [tripId]: text }));
    } catch {
      // It is sent again next time.
    }
  }
  // The trip may have changed meanwhile.
  const now = useStore.getState().trips[tripId];
  if (!answer.trip || !now) return;
  const { trip: next, ticks, packed } = applyDiveDeck(now, answer.trip);
  if (next !== now) useStore.getState().saveTrip(touch(next));
  if (ticks.length || packed.length) await postJSON(`/api/divedeck/${encodeURIComponent(tripId)}`, { profiles, ticks, packed });
}

/** Keeps the open trip and DiveDeck on this computer in step, when the connection is on in the settings. */
export function useDiveDeck(trip: Trip | undefined) {
  const on = !!useConfig()?.set.diveDeckUrl;
  const tripId = trip?.id;
  const plan = useMemo(() => (on && trip ? JSON.stringify(diveDeckPlan(trip)) : undefined), [on, trip]);
  const active = !!plan;

  useEffect(() => {
    if (!active || !tripId) return;
    let last = 0;
    let running = false;
    const run = () => {
      if (running || document.visibilityState === "hidden" || Date.now() - last < NOT_BEFORE_MS) return;
      last = Date.now();
      running = true;
      void exchange(tripId)
        .catch(() => undefined)
        .finally(() => {
          running = false;
        });
    };
    run();
    const timer = setInterval(run, EVERY_MS);
    window.addEventListener("focus", run);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", run);
    };
  }, [active, tripId]);

  useEffect(() => {
    if (!plan || !tripId || sentPlans()[tripId] === plan) return;
    const timer = setTimeout(() => void exchange(tripId).catch(() => undefined), SETTLED_MS);
    return () => clearTimeout(timer);
  }, [plan, tripId]);
}
