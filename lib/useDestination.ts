"use client";

import { useEffect, useState } from "react";
import { postJSON } from "./api";
import type { DestinationArea, SearchBias } from "./geo";
import type { Trip } from "./types";

const KEY = "tripdeck.areas";
/** Destinations looked up before, by name; null for those no map knows ("Somewhere warm"). */
type Areas = Record<string, DestinationArea | null>;

function savedAreas(): Areas {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Areas | null) ?? {};
  } catch {
    return {};
  }
}

const keyOf = (destination: string) => destination.trim().toLowerCase();

/** Where a destination is on the map; null when no map knows it. */
export async function lookUpDestination(destination: string): Promise<DestinationArea | null> {
  const key = keyOf(destination);
  const saved = savedAreas()[key];
  if (saved !== undefined) return saved;
  const { area } = await postJSON<{ area: DestinationArea | null }>("/api/places/area", { query: key.slice(0, 200) });
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...savedAreas(), [key]: area }));
  } catch {
    // not remembered: looked up again next time
  }
  return area;
}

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
    lookUpDestination(key)
      .then((area) => live && setFound({ key, area }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key]);
  return (found?.key === key && found.area) || undefined;
}
