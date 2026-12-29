import { decodePolyline, FOCUS_MAX_KM, haversineM } from "./geo";
import { participantsOf, takesPart, travellerSlot, waysOf } from "./participants";
import { computeDayTimeline, findBase, freshRoute } from "./timeline";
import { headsFor, IDEAS, leavesFrom, meetingText, type Item, type LatLng, type Trip } from "./types";

/** What the trip maps draw – shared by the desktop board and the phone app. */

export const DAY_COLORS = ["#0e7490", "#c2410c", "#7c3aed", "#15803d", "#be185d", "#1d4ed8", "#a16207", "#475569"];
/** One colour a traveller, for the ways of a day the group splits up; the same as --person-0…3 in app/palette.css. */
export const PERSON_COLORS = ["#9d174d", "#1e40af", "#166534", "#854d0e"];
export const dayColor = (index: number) => DAY_COLORS[index % DAY_COLORS.length];
/** Pins closer than this draw on top of each other. */
const SAME_SPOT_M = 50;

export interface Marker {
  key: string;
  item: Item;
  position: LatLng;
  label: string;
  color: string;
  title: string;
  /** A place an organised tour visits, drawn smaller than the card's own pin. */
  stop?: boolean;
  /** That place's name (the card is its tour). */
  stopName?: string;
}

/** Pin width plus a little room. */
const PIN_SPREAD_PX = 24;
/** Pins closer than this on screen cover each other (a pin is about 26 px wide). */
const OVERLAP_PX = 28;

/**
 * How far to the side to draw each pin so pins that land on the same spot of the screen at this zoom
 * (a flight and the rental at the airport) sit side by side instead of one on top of the other.
 * `project` gives a pin's place on screen; pins left out of `pins` aren't moved.
 */
export function screenShifts<P>(pins: P[], project: (pin: P) => { x: number; y: number }): Map<P, number> {
  const groups: { at: { x: number; y: number }; pins: P[] }[] = [];
  for (const pin of pins) {
    const at = project(pin);
    const group = groups.find((g) => Math.hypot(g.at.x - at.x, g.at.y - at.y) < OVERLAP_PX);
    if (group) group.pins.push(pin);
    else groups.push({ at, pins: [pin] });
  }
  const shifts = new Map<P, number>();
  for (const g of groups) {
    if (g.pins.length > 1) g.pins.forEach((p, i) => shifts.set(p, Math.round((i - (g.pins.length - 1) / 2) * PIN_SPREAD_PX)));
  }
  return shifts;
}

export interface Line {
  key: string;
  path: LatLng[];
  color: string;
  dashed: boolean;
}

/**
 * Where a map should zoom to: every pin except the far end of a flight (home, a stopover) more than
 * FOCUS_MAX_KM from all the other pins – the same rule as `focusItems`. A day of only flights shows them all.
 */
export function fitPoints(markers: Marker[]): LatLng[] {
  const isFlight = (m: Marker) => m.item.type === "transport" && m.item.transport?.kind === "flight";
  const ground = markers.filter((m) => !isFlight(m)).map((m) => m.position);
  const near = (p: LatLng) => ground.some((g) => haversineM(g, p) <= FOCUS_MAX_KM * 1000);
  return markers.filter((m) => !ground.length || !isFlight(m) || near(m.position)).map((m) => m.position);
}

export function pinClass(m: Marker, highlightId?: string): string {
  return `pin${m.stop ? " stop" : ""}${highlightId === m.item.id ? " active" : ""}`;
}

export type MapLayers = ReturnType<typeof buildLayers>;

/**
 * Brings the pins drawn on a map in line with `markers`, matched by key: pins that stay are updated
 * in place, new ones created and the rest removed – rather than rebuilding every pin on each edit
 * or highlight.
 */
export function syncPins<P>(
  pins: Map<string, P>,
  markers: Marker[],
  pin: { create: (m: Marker) => P; update: (p: P, m: Marker) => void; remove: (p: P) => void },
) {
  const keep = new Set(markers.map((m) => m.key));
  for (const [key, p] of pins) {
    if (keep.has(key)) continue;
    pin.remove(p);
    pins.delete(key);
  }
  for (const m of markers) {
    const p = pins.get(m.key);
    if (p) pin.update(p, m);
    else pins.set(m.key, pin.create(m));
  }
}

function cardMarker(item: Item, position: LatLng, label: string, color: string): Marker {
  return { key: item.id, item, position, label, color, title: `${label}. ${item.title}` };
}

/** A pin where a flight, ferry or train arrives, joined to its departure by a dashed line. */
function arrivalLayers(item: Item, label: string, color: string): { markers: Marker[]; lines: Line[] } {
  const to = item.transport?.toLocation;
  if (!to || !item.location) return { markers: [], lines: [] };
  return {
    markers: [
      {
        key: `${item.id}#to`,
        item,
        position: to,
        label: `${label}→`,
        color,
        title: `${item.transport?.to ?? to.address ?? "Arrival"} · ${item.title}`,
        stop: true,
        stopName: item.transport?.to ?? to.address,
      },
    ],
    lines: [{ key: `${item.id}-to`, path: [item.location, to], color, dashed: true }],
  };
}

/** A pin where to turn up, joined to the card's place by a dashed line. */
function meetingLayers(item: Item, label: string, color: string): { markers: Marker[]; lines: Line[] } {
  const at = item.meeting?.location;
  if (!at || !item.location || haversineM(at, item.location) < SAME_SPOT_M) return { markers: [], lines: [] };
  const name = meetingText(item);
  return {
    markers: [{ key: `${item.id}#meet`, item, position: at, label: `→${label}`, color, title: `${name} · ${item.title}`, stop: true, stopName: name }],
    lines: [{ key: `${item.id}-meet`, path: [at, item.location], color, dashed: true }],
  };
}

/** A small pin where the dive itself is, joined to the dive centre or pier by a dashed line. */
function siteLayers(item: Item, label: string, color: string): { markers: Marker[]; lines: Line[] } {
  const at = item.dive?.siteLocation;
  if (item.type !== "dive" || !at || !item.location || haversineM(at, item.location) < SAME_SPOT_M) return { markers: [], lines: [] };
  const name = item.dive?.site?.trim() || at.address || item.title;
  return {
    markers: [{ key: `${item.id}#site`, item, position: at, label: `${label}~`, color, title: `${name} · ${item.title}`, stop: true, stopName: name }],
    lines: [{ key: `${item.id}-site`, path: [item.location, at], color, dashed: true }],
  };
}

/** Small pins for the places an organised tour visits, and a dashed line from its pick-up point through them. */
function tourLayers(item: Item, pickUp: LatLng, label: string, color: string): { markers: Marker[]; lines: Line[] } {
  const stops = (item.tour?.stops ?? []).flatMap((s, k) => (s.location ? [{ ...s, k, location: s.location }] : []));
  if (!stops.length) return { markers: [], lines: [] };
  return {
    markers: stops.map((s) => ({
      key: `${item.id}#${s.k}`,
      item,
      position: s.location,
      label: `${label}.${s.k + 1}`,
      color,
      title: `${s.name} · ${item.title}`,
      stop: true,
      stopName: s.name,
    })),
    lines: [{ key: `${item.id}-tour`, path: [pickUp, ...stops.map((s) => s.location)], color, dashed: true }],
  };
}

/** The way between two cards: its route, else the dashed `straight` line. */
function legLines(trip: Trip, from: Item, to: Item, straight: LatLng[], d: number, color: string): Line[] {
  const route = freshRoute(trip, from, to);
  const legId = `${d}-${from.id}-${to.id}`;
  return [
    { key: legId, path: route?.polyline ? decodePolyline(route.polyline) : straight, color, dashed: !route?.polyline },
    // The day's colour only: the lines' own colours are in the list, on the map they would look like other days.
    ...(route?.polyline ? [] : (route?.transit ?? [])).flatMap((s, k) =>
      s.polyline ? [{ key: `${legId}-${k}`, path: decodePolyline(s.polyline), color, dashed: false }] : [],
    ),
  ];
}

/**
 * The pins and lines of a map: of every day and the Ideas (`days` null), or of the days named, a day id
 * or a list of day ids – a list may name IDEAS for the unscheduled cards too. With `person`, only what
 * that traveller takes part in. On a single day the group splits up, everybody has a colour of their own.
 */
export function buildLayers(trip: Trip, days: string | readonly string[] | null, onlyItemIds?: Set<string>, person?: string) {
  const only = days === null ? null : new Set(typeof days === "string" ? [days] : days);
  const selectedDayId = only?.size === 1 ? [...only][0] : null;
  const goes = (id: string) => !person || (trip.items[id] && (participantsOf(trip, trip.items[id])?.includes(person) ?? true));
  const visible = (id: string) => (!onlyItemIds || onlyItemIds.has(id)) && goes(id);
  const markers: Marker[] = [];
  const lines: Line[] = [];
  const shown = new Set<string>();

  trip.days.forEach((day, d) => {
    if (only && !only.has(day.id)) return;
    const color = dayColor(d);
    const cards = day.itemIds.map((id) => trip.items[id]).filter((i): i is Item => !!i);
    const split = cards.some((i) => participantsOf(trip, i));
    const colorOf = (who: string[] | undefined) =>
      selectedDayId && who?.length === 1 ? PERSON_COLORS[travellerSlot(trip, who[0])] : color;
    // Where each traveller comes from; one for the whole group on a day together.
    const people: (string | undefined)[] = split ? Object.keys(trip.travellers ?? {}) : [undefined];
    const from = new Map<string | undefined, Item | undefined>(people.map((p) => [p, findBase(trip, d)]));
    let n = 0;
    for (const id of day.itemIds) {
      const item = trip.items[id];
      if (!item?.location) continue;
      n++;
      const who = participantsOf(trip, item);
      const going = who ?? people;
      const before = new Map<Item, string[]>();
      for (const p of going) {
        const prev = from.get(p);
        if (prev && takesPart({ who: person ? [person] : undefined }, p)) before.set(prev, [...(before.get(prev) ?? []), ...(p ? [p] : [])]);
        from.set(p, item);
      }
      if (!visible(id)) continue;
      if (!shown.has(id)) {
        const color = colorOf(who);
        const label = item.type === "stay" ? "🏨" : String(n);
        const tour = tourLayers(item, item.location, label, color);
        const arrival = arrivalLayers(item, label, color);
        const meeting = meetingLayers(item, label, color);
        const site = siteLayers(item, label, color);
        markers.push(cardMarker(item, item.location, label, color), ...tour.markers, ...arrival.markers, ...meeting.markers, ...site.markers);
        lines.push(...tour.lines, ...arrival.lines, ...meeting.lines, ...site.lines);
        shown.add(id);
      }
      for (const [prev, who] of before) {
        const origin = leavesFrom(prev);
        if (!origin || prev.id === item.id || !visible(prev.id)) continue;
        lines.push(...legLines(trip, prev, item, [origin, headsFor(item) ?? item.location], d, colorOf(who.length < people.length ? who : undefined)));
      }
    }
    // Back to where you sleep, only where the way is known: a straight line home says nothing.
    const back = computeDayTimeline(trip, d).back;
    for (const way of back ? waysOf({ entries: [], back }) : []) {
      if (!way.fromId || !takesPart(way, person)) continue;
      const [last, stay] = [trip.items[way.fromId], trip.items[way.itemId]];
      if (last && stay && visible(last.id) && visible(stay.id) && freshRoute(trip, last, stay)?.polyline) {
        lines.push(...legLines(trip, last, stay, [], d, colorOf(way.who)));
      }
    }
  });

  if (!only || only.has(IDEAS)) {
    for (const id of trip.ideas) {
      const item = trip.items[id];
      if (item?.location && !shown.has(id)) {
        markers.push(cardMarker(item, item.location, "💡", "#64748b"));
      }
    }
  }
  if (selectedDayId && selectedDayId !== IDEAS) {
    // Show the morning's stay as context for a single day – unless a card already sits there (a tour
    // picking you up at the hotel), whose numbered pin it would hide.
    const index = trip.days.findIndex((d) => d.id === selectedDayId);
    const base = index >= 0 ? findBase(trip, index) : undefined;
    const covered = (at: LatLng) => markers.some((m) => !m.stop && haversineM(m.position, at) < SAME_SPOT_M);
    if (base?.location && !shown.has(base.id) && !covered(base.location)) {
      markers.push(cardMarker(base, base.location, "🏨", dayColor(index)));
    }
  }

  return { markers, lines };
}

