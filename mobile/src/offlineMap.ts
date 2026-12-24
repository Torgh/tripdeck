import type { StyleSpecification } from "maplibre-gl";
import { create } from "zustand";
import { tripPoints, tripTiles } from "@/lib/mapTiles";
import type { LatLng, Trip } from "@/lib/types";

/**
 * The trip's map kept on the phone, for when there is no internet: OpenFreeMap's tiles around its
 * places, with the fonts and icons they need, in Cache Storage. OpenFreeMap allows it as long as the
 * user starts each download, of at most 3,000 tiles and 50 MB, with at most 4 requests at a time.
 * Google's tiles may not be kept, so a build with a Google key shows this map too when offline.
 */
const HOST = "https://tiles.openfreemap.org/";
const STYLES = { light: "styles/liberty", dark: "styles/dark" } as const;
const WORKERS = 4;
const MAX_BYTES = 45_000_000;
/** Latin with its accents, Greek, Cyrillic, Arabic, Thai, Vietnamese and punctuation; the phone draws CJK itself. */
const GLYPHS = [0, 256, 512, 768, 1024, 1536, 3584, 7680, 8192].map((from) => `${from}-${from + 255}`);
const PREFIX = "tripdeck-map-";
export const PROTOCOL = "tripdeck-map";

export interface MapPack {
  cache: string;
  /** When it was downloaded. */
  at: number;
  bytes: number;
  points: LatLng[];
}

const SAVED = "tripdeck.maps";
function savedPacks(): Record<string, MapPack> {
  try {
    return (JSON.parse(localStorage.getItem(SAVED) ?? "{}") as Record<string, MapPack> | null) ?? {};
  } catch {
    return {};
  }
}

interface Progress {
  tripId: string;
  /** 0–1 */
  done: number;
  stop: () => void;
}

export const useMapPacks = create<{ packs: Record<string, MapPack>; progress?: Progress }>(() => ({ packs: savedPacks() }));

function setPack(tripId: string, pack: MapPack | undefined) {
  const { [tripId]: old, ...rest } = useMapPacks.getState().packs;
  const packs = pack ? { ...rest, [tripId]: pack } : rest;
  localStorage.setItem(SAVED, JSON.stringify(packs));
  useMapPacks.setState({ packs });
  if (old && old.cache !== pack?.cache) void caches.delete(old.cache);
}

export const removeMap = (tripId: string) => setPack(tripId, undefined);

/** Frees what an interrupted download or a trip that is gone left behind. */
export async function tidyMaps(tripIds: string[]) {
  const { packs, progress } = useMapPacks.getState();
  if (progress) return;
  for (const id of Object.keys(packs)) if (!tripIds.includes(id)) removeMap(id);
  const used = new Set(Object.values(useMapPacks.getState().packs).map((p) => p.cache));
  for (const name of await caches.keys()) if (name.startsWith(PREFIX) && !used.has(name)) await caches.delete(name);
}

type VectorSource = { type: "vector"; url?: string };

/** The style with its sources written out, so that it needs nothing else from the network. */
async function wholeStyle(path: string, get: (url: string) => Promise<ArrayBuffer>): Promise<StyleSpecification> {
  const json = async <T,>(url: string) => JSON.parse(new TextDecoder().decode(await get(url))) as T;
  const style = await json<StyleSpecification>(HOST + path);
  for (const [id, source] of Object.entries(style.sources)) {
    const { url } = source as VectorSource;
    if (source.type !== "vector" || !url) continue;
    const { tiles, minzoom, maxzoom, attribution } = await json<{ tiles: string[]; minzoom: number; maxzoom: number; attribution: string }>(url);
    style.sources[id] = { type: "vector", tiles, minzoom, maxzoom, attribution };
  }
  return style;
}

/** Downloads the map of the trip's places; false when it was stopped. Throws when the connection or the space runs out. */
export async function downloadMap(trip: Trip): Promise<boolean> {
  if (useMapPacks.getState().progress) return false;
  const stop = new AbortController();
  const progress = (done: number) => useMapPacks.setState({ progress: { tripId: trip.id, done, stop: () => stop.abort() } });
  progress(0);
  const name = `${PREFIX}${trip.id}-${Date.now()}`;
  let bytes = 0;
  const get = async (url: string): Promise<ArrayBuffer> => {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(30_000)]) });
        // The sea has no tile: an empty one.
        if (res.status === 404 || res.status === 204) return new ArrayBuffer(0);
        if (!res.ok) throw new Error(`Map: ${res.status}`);
        return await res.arrayBuffer();
      } catch (err) {
        if (stop.signal.aborted || attempt >= 2) throw err;
        await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
  };
  try {
    const cache = await caches.open(name);
    const keep = async (url: string) => {
      const data = await get(url);
      bytes += data.byteLength;
      await cache.put(url, new Response(data));
    };
    const urls = new Set<string>();
    const tileUrls: string[] = [];
    for (const path of Object.values(STYLES)) {
      const style = await wholeStyle(path, get);
      await cache.put(HOST + path, new Response(JSON.stringify(style)));
      for (const size of ["", "@2x"]) for (const type of ["json", "png"]) urls.add(`${style.sprite as string}${size}.${type}`);
      const fonts = style.layers.flatMap((l) => ((l.layout as { "text-font"?: unknown } | undefined)?.["text-font"] as string[] | undefined) ?? []);
      for (const font of new Set(fonts.filter((f) => typeof f === "string"))) {
        for (const range of GLYPHS) urls.add(style.glyphs!.replace("{fontstack}", encodeURIComponent(font)).replace("{range}", range));
      }
      for (const source of Object.values(style.sources)) {
        const { tiles, maxzoom = 14 } = source as { tiles?: string[]; maxzoom?: number };
        if (!tiles?.[0]) continue;
        for (const tile of tripTiles(trip)) {
          const [z, x, y] = tile.split("/");
          if (Number(z) <= maxzoom) tileUrls.push(tiles[0].replace("{z}", z).replace("{x}", x).replace("{y}", y));
        }
      }
    }
    // Both looks share the tiles.
    const queue = [...new Set([...urls, ...tileUrls])];
    const total = queue.length;
    let done = 0;
    const work = async () => {
      // The closest zooms come last, so a very dense city loses only those.
      for (let url = queue.shift(); url && bytes < MAX_BYTES; url = queue.shift()) {
        await keep(url);
        done++;
        if (done % 5 === 0) progress(done / total);
      }
    };
    await Promise.all(Array.from({ length: WORKERS }, work));
    setPack(trip.id, { cache: name, at: Date.now(), bytes, points: tripPoints(trip) });
    return true;
  } catch (err) {
    const stopped = stop.signal.aborted;
    stop.abort();
    await caches.delete(name);
    if (stopped) return false;
    throw err;
  } finally {
    useMapPacks.setState({ progress: undefined });
  }
}

/** The kept map's style, reading everything through `PROTOCOL`; undefined when there is none. */
export async function keptStyle(tripId: string, dark: boolean): Promise<StyleSpecification | undefined> {
  const pack = useMapPacks.getState().packs[tripId];
  if (!pack) return undefined;
  const saved = await caches.match(HOST + STYLES[dark ? "dark" : "light"], { cacheName: pack.cache });
  if (!saved) return undefined;
  return JSON.parse((await saved.text()).replaceAll(HOST, `${PROTOCOL}://${pack.cache}/`)) as StyleSpecification;
}

/** Answers MapLibre's requests for the kept map from Cache Storage. */
export async function readKept({ url, type }: { url: string; type?: string }): Promise<{ data: ArrayBuffer | object }> {
  const [, cacheName, path] = /^[\w-]+:\/\/([^/]+)\/(.*)$/.exec(url) ?? [];
  const kept = await caches.match(HOST + path, { cacheName });
  if (!kept) {
    // Letters of a script that was not kept: without them, not without the whole tile.
    if (path?.startsWith("fonts/")) return { data: new ArrayBuffer(0) };
    // MapLibre then stretches the wider tile it has.
    throw new Error("Not on this phone.");
  }
  return { data: type === "json" ? ((await kept.json()) as object) : await kept.arrayBuffer() };
}
