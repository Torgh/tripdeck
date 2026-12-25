import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";
import { onDark } from "@/lib/colors";
import { fitPoints, pinClass, screenShifts, syncPins, type MapLayers, type Marker } from "@/lib/mapLayers";
import type { LatLng } from "@/lib/types";
import { nameInLanguage } from "@/lib/mapLabels";
import { useLang } from "@/lib/useLang";
import { chooseBasemap, isDark, keptBasemap, offlineStyle, type Basemap } from "./basemap";
import { PROTOCOL, readKept } from "./offlineMap";

// MapLibre can't find its worker from inside a bundle; ship it as an asset of the app.
maplibregl.setWorkerUrl(workerUrl);
// The trip's own map, kept on the phone (offlineMap.ts).
maplibregl.addProtocol(PROTOCOL, readKept);

const toLngLat = (p: LatLng): [number, number] => [p.lng, p.lat];
const COPYRIGHT_DELAY_MS = 500;

/** A pin on the map and the marker it shows now (read when it is tapped). */
interface Pin {
  marker: maplibregl.Marker;
  data: Marker;
}

interface Props {
  tripId: string;
  layers: MapLayers;
  /** Changes when the map should frame its stops again (another day, or the pane was resized). */
  fitKey: string;
  highlightId?: string;
  onPinTap: (marker: Marker) => void;
}

export function MapView({ tripId, layers, fitKey, highlightId, onPinTap }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pinsRef = useRef(new Map<string, Pin>());
  /** Pins on the same spot of the screen side by side; again after every zoom. */
  const spreadPins = () => {
    const map = mapRef.current;
    if (!map) return;
    const pins = [...pinsRef.current.values()];
    const shifts = screenShifts(pins, (p) => map.project(toLngLat(p.data.position)));
    for (const p of pins) p.marker.setOffset([shifts.get(p) ?? 0, 0]);
  };
  const langRef = useRef(useLang());
  const spreadRef = useRef(spreadPins);
  useEffect(() => {
    spreadRef.current = spreadPins;
  });
  const layersRef = useRef(layers);
  const tapRef = useRef(onPinTap);
  /** The card whose pin was just tapped: the map is already looking at it. */
  const tappedRef = useRef<string>(undefined);
  useEffect(() => {
    layersRef.current = layers;
    tapRef.current = onPinTap;
  });

  /** Set while Google's tiles are showing: their copyright for the area in view. */
  const [googleCopyright, setGoogleCopyright] = useState<string>();

  useEffect(() => {
    // Start on the plain background so pins show at once; the real map replaces it when it's ready.
    const map = new maplibregl.Map({
      container: container.current!,
      style: offlineStyle(),
      bounds: boundsOf(layersRef.current),
      fitBoundsOptions: { padding: 40, maxZoom: 14 },
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.on("zoom", () => spreadRef.current());
    // MapLibre opens the compact attribution until the map is first dragged; on a phone it covers the
    // bottom of the map. Start with the (i) only, once the real map's credits are in; a tap opens them.
    const collapseAttribution = () => {
      const attrib = map.getContainer().querySelector(".maplibregl-ctrl-attrib.maplibregl-compact");
      if (!attrib || attrib.classList.contains("maplibregl-attrib-empty")) return;
      attrib.classList.remove("maplibregl-compact-show");
      map.off("idle", collapseAttribution);
    };
    map.on("idle", collapseAttribution);
    map.touchZoomRotate.disableRotation();
    // The route lines live in the style, so add them again whenever a style (re)loads.
    let waiting = false;
    map.on("style.load", () => {
      waiting = false;
      nameInLanguage(map, langRef.current);
      addLegLayers(map);
      setLegs(map, layersRef.current);
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    let basemap: Basemap | undefined;
    const show = (chosen: Basemap | undefined) => {
      clearTimeout(timer);
      basemap = chosen;
      setGoogleCopyright(chosen?.google && "Google");
      waiting = !!chosen && !chosen.kept;
      map.setStyle(chosen?.style ?? offlineStyle(), { diff: false });
      if (waiting) timer = setTimeout(giveUp, 8000);
      if (chosen?.google) updateCopyright();
    };
    // A tile server that can't be reached, or never answers: the map kept on the phone, or the plain background.
    const giveUp = () => {
      if (!waiting) return;
      waiting = false;
      void keptBasemap(tripId).then((kept) => !cancelled && show(kept));
    };
    map.on("error", giveUp);

    const updateCopyright = () => {
      if (!basemap?.google) return;
      const b = map.getBounds();
      basemap.google
        .copyright({ north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest() }, map.getZoom())
        .then((c) => !cancelled && setGoogleCopyright(c || "Google"))
        .catch(() => undefined);
    };
    // Asked once the map has settled, not after every pan and zoom on the way.
    let copyrightTimer: ReturnType<typeof setTimeout> | undefined;
    map.on("moveend", () => {
      clearTimeout(copyrightTimer);
      copyrightTimer = setTimeout(updateCopyright, COPYRIGHT_DELAY_MS);
    });

    const load = () => void chooseBasemap(tripId).then((chosen) => !cancelled && chosen && show(chosen));
    load();
    // The connection comes and goes on the way. Without a kept map, the tiles already on the screen stay.
    const onOnline = () => (!basemap || basemap.kept) && load();
    const onOffline = () => void keptBasemap(tripId).then((kept) => !cancelled && kept && !navigator.onLine && show(kept));
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    mapRef.current = map;
    const pins = pinsRef.current;
    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      clearTimeout(timer);
      clearTimeout(copyrightTimer);
      map.remove();
      mapRef.current = null;
      pins.clear();
    };
  }, [tripId]);

  useEffect(() => {
    const map = mapRef.current;
    if (map?.isStyleLoaded()) setLegs(map, layers);
  }, [layers]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const draw = ({ marker, data: m }: Pin) => {
      const el = marker.getElement();
      el.setAttribute("aria-label", m.title);
      const pin = el.firstElementChild as HTMLElement;
      pin.className = pinClass(m, highlightId);
      pin.style.background = m.color;
      pin.firstElementChild!.textContent = m.label;
      marker.setLngLat(toLngLat(m.position));
    };
    syncPins(pinsRef.current, layers.markers, {
      create: (m) => {
        // MapLibre positions the outer element with a transform, so the rotated pin goes inside it.
        const el = document.createElement("button");
        el.className = "pin-hit";
        el.appendChild(document.createElement("div")).appendChild(document.createElement("span"));
        const pin: Pin = { marker: new maplibregl.Marker({ element: el, anchor: "bottom" }), data: m };
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          tappedRef.current = pin.data.item.id;
          map.easeTo({ center: toLngLat(pin.data.position), duration: 400 });
          tapRef.current(pin.data);
        });
        draw(pin);
        pin.marker.addTo(map);
        return pin;
      },
      update: (pin, m) => {
        pin.data = m;
        draw(pin);
      },
      remove: (pin) => pin.marker.remove(),
    });
    spreadRef.current();
  }, [layers, highlightId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const fit = () => {
      map.resize();
      const bounds = boundsOf(layersRef.current);
      if (bounds) map.fitBounds(bounds, { padding: 40, maxZoom: 14, duration: 0 });
    };
    fit();
    // Again once the pane has finished opening (0.2 s in app.css): until then it is only a few pixels high.
    const opened = setTimeout(fit, 250);
    return () => clearTimeout(opened);
  }, [fitKey]);

  // A card tapped in the list: bring its pin into view.
  useEffect(() => {
    if (highlightId && highlightId === tappedRef.current) return;
    tappedRef.current = undefined;
    const target = layersRef.current.markers.find((m) => m.item.id === highlightId && !m.stop);
    if (target) mapRef.current?.easeTo({ center: toLngLat(target.position), duration: 400 });
  }, [highlightId]);

  return (
    <div className="map-wrap">
      <div ref={container} className="map" />
      {googleCopyright && (
        <div className="google-attribution">
          <img src="https://maps.gstatic.com/mapfiles/api-3/images/google_white5.png" alt="Google" height={14} />
          <span>{googleCopyright}</span>
        </div>
      )}
    </div>
  );
}

function boundsOf(layers: MapLayers): maplibregl.LngLatBounds | undefined {
  const [first, ...rest] = fitPoints(layers.markers).map(toLngLat);
  if (!first) return undefined;
  const bounds = new maplibregl.LngLatBounds(first, first);
  rest.forEach((p) => bounds.extend(p));
  // A single stop would zoom in to street level; give it some surroundings.
  if (!rest.length) return bounds.extend([first[0] - 0.01, first[1] - 0.01]).extend([first[0] + 0.01, first[1] + 0.01]);
  return bounds;
}

function addLegLayers(map: maplibregl.Map) {
  if (map.getSource("legs")) return;
  map.addSource("legs", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  const paint: maplibregl.LineLayerSpecification["paint"] = {
    "line-color": ["get", "color"],
    "line-width": 4,
    "line-opacity": 0.85,
  };
  map.addLayer({ id: "legs-solid", type: "line", source: "legs", filter: ["!", ["get", "dashed"]], paint });
  map.addLayer({
    id: "legs-dashed",
    type: "line",
    source: "legs",
    filter: ["get", "dashed"],
    // Round dots, like the route on the TripDeck logo.
    layout: { "line-cap": "round" },
    paint: { ...paint, "line-dasharray": [0, 2] },
  });
}

function setLegs(map: maplibregl.Map, layers: MapLayers) {
  const dark = isDark();
  (map.getSource("legs") as maplibregl.GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: layers.lines.map((l) => ({
      type: "Feature",
      properties: { color: dark ? onDark(l.color) : l.color, dashed: l.dashed },
      geometry: { type: "LineString", coordinates: l.path.map(toLngLat) },
    })),
  });
}
