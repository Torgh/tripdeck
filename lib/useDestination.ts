"use client";

import { useEffect, useState } from "react";
import { postJSON } from "./api";
import type { SearchBias } from "./geo";
import type { Trip } from "./types";

const KEY = "tripdeck.areas";
/** Destinations looked up before, by name; null for those no map knows ("Somewhere warm"). */
type Areas = Record<string, SearchBias | null>;

function savedAreas(): Areas {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Areas | null) ?? {};
  } catch {
    return {};
  }
}

const keyOf = (destination: string) => destination.trim().toLowerCase();

/**
 * Where the trip goes, from its destination: only until a card has a place, as the cards say it
 * better. Undefined while it is looked up, offline, or when the destination is not on the map.
 */
export function useDestination(trip: Trip): SearchBias | undefined {
  const needed = trip.destination.trim().length >= 2 && !Object.values(trip.items).some((i) => i.location);
  const key = needed ? keyOf(trip.destination) : "";
  const [found, setFound] = useState<{ key: string; area: SearchBias | null }>();
  useEffect(() => {
    if (!key) return;
    let live = true;
    const show = (area: SearchBias | null) => live && setFound({ key, area });
    const saved = savedAreas()[key];
    const lookup =
      saved !== undefined
        ? Promise.resolve(saved)
        : postJSON<{ area: SearchBias | null }>("/api/places/area", { query: key.slice(0, 200) }).then(({ area }) => {
            try {
              localStorage.setItem(KEY, JSON.stringify({ ...savedAreas(), [key]: area }));
            } catch {
              // not remembered: looked up again next time
            }
            return area;
          });
    lookup.then(show).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key]);
  return (found?.key === key && found.area) || undefined;
}
