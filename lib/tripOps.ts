import { HttpError } from "./server/errors";
import { nanoid } from "nanoid";
import { orderLanes, waysOf } from "./participants";
import { computeTripTimeline } from "./timeline";
import { IDEAS, type ContainerId, type Day, type Item, type TravelMode, type Trip } from "./types";
import { handOverBooking } from "./sharedBooking";

/** Pure trip operations shared by the browser store and the MCP server. */

export const newId = () => nanoid(10);

export function newDay(): Day {
  return { id: newId(), itemIds: [], startTime: "09:00" };
}

/**
 * A new trip. Without `startDate` it is an early plan with open dates: `days` undated days (none by
 * default – the cards wait in Ideas) and an optional rough `timing`.
 */
export function createTrip(init: {
  name: string;
  destination: string;
  startDate?: string;
  days?: number;
  timing?: string;
  interests?: string;
  defaultMode?: TravelMode;
}): Trip {
  const dated = !!init.startDate;
  const days = Math.max(dated ? 1 : 0, Math.floor(init.days ?? (dated ? 1 : 0)));
  const timing = init.timing?.trim();
  return {
    id: newId(),
    name: init.name,
    destination: init.destination,
    ...(dated ? { startDate: init.startDate } : timing ? { timing } : {}),
    interests: init.interests ?? "",
    defaultMode: init.defaultMode ?? "DRIVE",
    days: Array.from({ length: days }, newDay),
    ideas: [],
    items: {},
    legs: {},
    updatedAt: new Date().toISOString(),
  };
}

/** A trip file has its start date – or, for an early plan with open dates, at least its name. */
function isNamedOrDated(t: Partial<Trip>): boolean {
  return typeof t.startDate === "string" ? t.startDate !== "" : typeof t.name === "string";
}

/**
 * Validates the minimal shape of an imported trip file. By default it gets a fresh id, so importing
 * a file twice gives two trips; `keepId` keeps the file's id and date so a re-import replaces it.
 */
export function parseTripFile(json: unknown, { keepId = false } = {}): Trip {
  const t = json as Partial<Trip>;
  if (!t || typeof t !== "object" || !Array.isArray(t.days) || typeof t.items !== "object" || !isNamedOrDated(t)) {
    throw new HttpError(400, "This file is not a TripDeck trip export.", "notATrip");
  }
  const kept = keepId && typeof t.id === "string" && t.id !== "";
  return {
    ...(t as Trip),
    id: kept ? t.id! : newId(),
    ideas: t.ideas ?? [],
    legs: t.legs ?? {},
    interests: t.interests ?? "",
    defaultMode: t.defaultMode ?? "DRIVE",
    updatedAt: kept && t.updatedAt ? t.updatedAt : new Date().toISOString(),
  };
}

/**
 * Gives the trip dates: day 1 is `startDate` and the trip runs `count` days, grown or shrunk at the
 * end (cards from removed days move to Ideas). The rough timing of an early plan is no longer needed.
 */
export function setDates(trip: Trip, startDate: string, count: number): Trip {
  const { timing: _timing, ...rest } = trip;
  return setDayCount({ ...rest, startDate }, count);
}

/** Opens the dates again: the days stay, numbered but undated, and `timing` says when, roughly. */
export function clearDates(trip: Trip, timing?: string): Trip {
  const { startDate: _startDate, timing: _timing, ...rest } = trip;
  const rough = timing?.trim();
  return rough ? { ...rest, timing: rough } : rest;
}

/** Grow or shrink the trip to `count` days; cards from removed days move to Ideas. */
export function setDayCount(trip: Trip, count: number): Trip {
  const n = Math.max(1, Math.floor(count));
  if (n >= trip.days.length) {
    return { ...trip, days: [...trip.days, ...Array.from({ length: n - trip.days.length }, newDay)] };
  }
  const removed = trip.days.slice(n);
  return { ...trip, days: trip.days.slice(0, n), ideas: [...trip.ideas, ...removed.flatMap((d) => d.itemIds)] };
}

/**
 * A new trip with the same plan: places, days, times and notes, with its dates open. What belongs to
 * the old one stays behind – booking numbers and statuses, payments, the entry check, a diver's
 * preparation and log, expenses, insurance policies and timetables. Providers, links and prices stay, as a guide.
 */
export function copyTrip(trip: Trip, name: string): Trip {
  const { startDate: _s, timing: _t, entry: _e, expenses: _x, journal: _j, mergedFrom: _m, emergency, ...copied } = structuredClone(trip);
  const { tasks: oldTasks, ...plan } = copied;
  const items = Object.fromEntries(
    Object.values(plan.items).map((item) => {
      const next: Item = { ...item };
      delete next.startUnsure;
      if (item.booking) {
        const { provider, url, price, onSite, cash, partOf } = item.booking;
        const kept = Object.entries({ provider, url, price, onSite, cash, partOf }).filter(([, v]) => v !== undefined);
        if (kept.length) next.booking = Object.fromEntries(kept);
        else delete next.booking;
      }
      if (item.dive) {
        const { prep: _prep, prepRemovedAt: _removed, endedAt: _ended, log: _log, ...dive } = item.dive;
        next.dive = dive;
      }
      return [item.id, next];
    }),
  );
  const legs = Object.fromEntries(
    Object.entries(plan.legs).map(([key, leg]) => {
      const { error: _error, result, ...rest } = leg;
      return [key, result && !result.transit ? { ...rest, result } : rest];
    }),
  );
  // The same things to pack, none of them packed yet.
  const packing = plan.packing && Object.fromEntries(Object.values(plan.packing).filter((p) => !p.diveDeck).map(({ done: _done, ...p }) => [p.id, p]));
  // Your own to-dos again, open and without the old dates; not the countdown's ticks or DiveDeck's list.
  const tasks = Object.fromEntries(
    Object.values(oldTasks ?? {})
      .filter((task) => !task.step && !task.diveDeck)
      .map(({ done: _done, due: _due, ...task }) => [task.id, task]),
  );
  // Emergency numbers are the country's; the policies were for the old dates.
  const numbers = emergency && { ...(emergency.countries && { countries: emergency.countries }), ...(emergency.diving && { diving: emergency.diving }) };
  return { ...plan, items, legs, ...(numbers && Object.keys(numbers).length ? { emergency: numbers } : {}), ...(packing ? { packing } : {}), ...(Object.keys(tasks).length ? { tasks } : {}), id: newId(), name, updatedAt: new Date().toISOString() };
}

/** After a change of which cards follow which, or whom they are for: the lanes in order, no routes left over. */
export const tidy = (trip: Trip): Trip => pruneLegs(orderLanes(trip));

export function touch(trip: Trip): Trip {
  return { ...trip, updatedAt: new Date().toISOString() };
}

/** Container id -> ordered item ids. */
export function containersOf(trip: Trip): Record<ContainerId, string[]> {
  const out: Record<ContainerId, string[]> = { [IDEAS]: trip.ideas };
  for (const d of trip.days) out[d.id] = d.itemIds;
  return out;
}

export function withContainers(trip: Trip, containers: Record<ContainerId, string[]>): Trip {
  return {
    ...trip,
    ideas: containers[IDEAS] ?? trip.ideas,
    days: trip.days.map((d) => (containers[d.id] ? { ...d, itemIds: containers[d.id] } : d)),
  };
}

export function containerOfItem(trip: Trip, itemId: string): ContainerId | undefined {
  if (trip.ideas.includes(itemId)) return IDEAS;
  return trip.days.find((d) => d.itemIds.includes(itemId))?.id;
}

function detach(trip: Trip, itemId: string): Trip {
  return {
    ...trip,
    ideas: trip.ideas.filter((id) => id !== itemId),
    days: trip.days.map((d) => ({ ...d, itemIds: d.itemIds.filter((id) => id !== itemId) })),
  };
}

function insertAt(list: string[], id: string, index?: number): string[] {
  const out = [...list];
  out.splice(index == null ? out.length : Math.max(0, Math.min(index, out.length)), 0, id);
  return out;
}

export function addItem(trip: Trip, item: Item, container: ContainerId, index?: number): Trip {
  const containers = containersOf(trip);
  const target = containers[container] ? container : IDEAS;
  return withContainers(
    { ...trip, items: { ...trip.items, [item.id]: item } },
    { [target]: insertAt(containers[target], item.id, index) },
  );
}

export function moveItem(trip: Trip, itemId: string, container: ContainerId, index?: number): Trip {
  const detached = detach(trip, itemId);
  const containers = containersOf(detached);
  const target = containers[container] ? container : IDEAS;
  return withContainers(detached, { [target]: insertAt(containers[target], itemId, index) });
}

/**
 * Puts a copy of a card in `container`: the same café on another day. The place, times and notes come
 * along; the booking and the dive's preparation belong to the original.
 */
export function copyItem(trip: Trip, itemId: string, container: ContainerId): Trip {
  const original = trip.items[itemId];
  if (!original) return trip;
  const { booking: _b, aiReason: _a, ...rest } = structuredClone(original);
  const copy: Item = { ...rest, id: newId(), ...(rest.dive && { dive: { ...rest.dive, prep: undefined } }) };
  const beside = containerOfItem(trip, itemId) === container ? containersOf(trip)[container].indexOf(itemId) + 1 : undefined;
  return addItem(trip, copy, container, beside);
}

export function removeItem(before: Trip, itemId: string): Trip {
  const trip = handOverBooking(before, itemId);
  const { [itemId]: _removed, ...items } = trip.items;
  const legs = Object.fromEntries(Object.entries(trip.legs).filter(([k]) => !k.split(">").includes(itemId)));
  return { ...detach(trip, itemId), items, legs };
}

export function moveDay(trip: Trip, from: number, to: number): Trip {
  const days = [...trip.days];
  const [moved] = days.splice(from, 1);
  days.splice(to, 0, moved);
  return { ...trip, days };
}

/** Sets a day's order. `itemIds` must be a permutation of the day's current cards. */
export function reorderDay(trip: Trip, dayId: string, itemIds: string[]): Trip {
  const day = trip.days.find((d) => d.id === dayId);
  if (!day) throw new Error("Unknown day.");
  const current = new Set(day.itemIds);
  if (itemIds.length !== current.size || new Set(itemIds).size !== current.size || !itemIds.every((id) => current.has(id))) {
    throw new Error("item_ids must list every card of that day exactly once.");
  }
  return withContainers(trip, { [dayId]: itemIds });
}

/**
 * Forgets what was stored for pairs of cards that are no longer one after the other: the route (with
 * its line and public-transport rides) and any routing error, and the whole leg when it only followed
 * the default mode. A mode or minutes picked for the leg stay, in case the cards come together again;
 * the route then comes back from the server's cache (lib/server/cache.ts) without asking Google.
 * Without this, every reordering left a route behind and the trip file kept growing.
 */
export function pruneLegs(trip: Trip): Trip {
  const used = new Set(
    computeTripTimeline(trip).flatMap((tl) => waysOf(tl).flatMap((w) => (w.fromId ? [`${w.fromId}>${w.itemId}`] : []))),
  );
  let changed = false;
  const legs: Trip["legs"] = {};
  for (const [key, leg] of Object.entries(trip.legs)) {
    if (used.has(key)) {
      legs[key] = leg;
      continue;
    }
    const chosen = !(leg.auto ?? leg.mode === trip.defaultMode) || leg.manualMin != null;
    if (chosen && !leg.result && !leg.error) {
      legs[key] = leg;
      continue;
    }
    changed = true;
    if (chosen) {
      const { result: _result, error: _error, ...kept } = leg;
      legs[key] = kept;
    }
  }
  return changed ? { ...trip, legs } : trip;
}
