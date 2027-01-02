"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";
import { useConfig } from "@/lib/config";
import { buildLayers } from "@/lib/mapLayers";
import type { Trip } from "@/lib/types";
import { useDestination } from "@/lib/useDestination";
import { useT } from "@/lib/useLang";
import { useTheme } from "@/lib/useTheme";

function loading() {
  return <MapLoading />;
}

function MapLoading() {
  const t = useT();
  return <div className="map-placeholder">{t("map.loading")}</div>;
}
// Each map library is large and only one is ever used, so it is downloaded when the map is shown.
const GoogleMap = dynamic(() => import("./GoogleMap").then((m) => m.GoogleMap), { ssr: false, loading });
const OsmMap = dynamic(() => import("./OsmMap").then((m) => m.OsmMap), { ssr: false, loading });

export function TripMap({
  trip,
  days,
  highlightId,
  onMarkerClick,
  onlyItemIds,
  staticView = false,
  person,
}: {
  trip: Trip;
  /** null for every day and the Ideas; else a day id or a list of them (IDEAS for the Ideas). */
  days: string | readonly string[] | null;
  highlightId?: string;
  onMarkerClick?: (itemId: string) => void;
  /** Show (and frame) only these cards and the legs between them. */
  onlyItemIds?: Set<string>;
  /** A still picture for printing: no controls, no gestures, no animation. */
  staticView?: boolean;
  /** Only what this traveller takes part in. */
  person?: string;
}) {
  const config = useConfig();
  const theme = useTheme();
  const layers = useMemo(() => buildLayers(trip, days, onlyItemIds, person), [trip, days, onlyItemIds, person]);
  const fitKey = `${typeof days === "string" ? days : days?.join(",")}|${layers.markers.length}|${person ?? ""}`;
  // Before the first card has a place: the region the trip goes to, not the whole world.
  const area = useDestination(trip);
  const highlight = highlightId ? trip.items[highlightId]?.location : undefined;

  if (!config) return loading();

  // Without a Google browser key, an OpenStreetMap-based map needs no setup at all.
  if (!config.googleMapsBrowserKey) {
    // Paper is white, whatever the screen is.
    const dark = theme === "dark" && !staticView;
    return (
      <OsmMap
        key={String(dark)}
        dark={dark}
        layers={layers}
        area={area}
        fitKey={fitKey}
        staticView={staticView}
        highlight={highlight}
        highlightId={highlightId}
        onMarkerClick={onMarkerClick ?? (() => {})}
      />
    );
  }

  return (
    <GoogleMap
      apiKey={config.googleMapsBrowserKey}
      mapId={config.googleMapId}
      dark={theme === "dark"}
      layers={layers}
      area={area}
      fitKey={fitKey}
      staticView={staticView}
      highlight={highlight}
      highlightId={highlightId}
      onMarkerClick={onMarkerClick}
    />
  );
}
