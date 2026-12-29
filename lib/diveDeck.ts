import { thinProfile } from "./diveLog";
import { prepBasis } from "./divePrep";
import { haversineM } from "./geo";
import { tripDayDate } from "./itinerary";
import { equal } from "./merge";
import { tripBudget } from "./money";
import { participantsOf } from "./participants";
import { dayDate, isoDate } from "./time";
import { diveGas, type DiveDetails, type DiveLogEntry, type DivePrep, type Item, type PackItem, type Trip, type TripTask } from "./types";

/**
 * The optional connection with DiveDeck on the same computer: what TripDeck reads from it and sends to
 * it without an AI in between. Each app stays complete on its own; everything here only adds to a trip.
 */

/** A dive card as DiveDeck has it, with what the dive log adds. */
export interface DiveDeckCard {
  itemId: string;
  date?: string;
  startTime?: string;
  site?: string;
  maxDepthM?: number;
  gas?: string;
  dives?: number;
  verdict?: { status: DivePrep["status"]; summary: string; savedAt: string };
  /** Its first check from the log, for a card without a verdict. */
  check?: { status: DivePrep["status"]; reasons: string[] };
  prep?: { markdown: string; savedAt: string };
  /** The dive site's position. */
  at?: { lat: number; lng: number };
  logged: DiveLogEntry[];
}

/** What TripDeck uses of DiveDeck's copy of a trip. */
export interface DiveDeckTrip {
  /** The trip's page there. */
  url: string;
  dives: DiveDeckCard[];
  todos: { id: string; text: string; done: boolean }[];
  /** The diver's own gear for this trip. */
  bag?: { id: string; name: string; weightKg?: number; packed: boolean }[];
  flights: { date: string; time?: string }[];
  /** Sites of the diver's wish list sent to this trip. */
  wishes?: { cardId: string; name: string; location?: string; lat?: number; lng?: number; maxDepthM?: number; notes?: string }[];
  emergency?: { chamber?: string; chamberPhone?: string; danPhone?: string; source?: string; savedAt: string };
}

/** The trip as DiveDeck wants it: its dive cards and flights. */
export interface DiveDeckPlan {
  name: string;
  destination?: string;
  startDate?: string;
  endDate?: string;
  flights: { date: string; time?: string; from?: string; to?: string }[];
  /** What the dive cards cost one diver; null when no price says it. */
  diveCost?: { amount: number; currency: string } | null;
  dives: {
    itemId: string;
    title: string;
    day?: number;
    date?: string;
    startTime?: string;
    site?: string;
    center?: string;
    lat?: number;
    lng?: number;
    maxDepthM?: number;
    gas?: string;
    dives?: number;
  }[];
}

/**
 * What the dive cards on the days cost one diver. Only when their prices are in one currency: exchange
 * rates move, and each new one would be a new plan to send.
 */
export function diveCost(trip: Trip): { amount: number; currency: string } | null {
  const lines = tripBudget(trip).lines.filter((l) => l.item.type === "dive");
  const currency = lines[0]?.price.currency;
  if (!currency || lines.some((l) => l.price.currency !== currency)) return null;
  const everybody = Math.max(1, Object.keys(trip.travellers ?? {}).length);
  const amount = lines.reduce((sum, l) => sum + l.price.amount / (participantsOf(trip, l.item)?.length ?? everybody), 0);
  return amount > 0 ? { amount: Math.round(amount * 100) / 100, currency } : null;
}

/** What to send; undefined for a trip without dives, which DiveDeck has no use for. */
export function diveDeckPlan(trip: Trip): DiveDeckPlan | undefined {
  const date = (d: number) => {
    const day = tripDayDate(trip, d);
    return day && isoDate(day);
  };
  // Cards in Ideas go too: one left out would lose its preparation there.
  const places: [string, number | undefined][] = [
    ...trip.days.flatMap((day, d) => day.itemIds.map((id): [string, number] => [id, d])),
    ...trip.ideas.map((id): [string, undefined] => [id, undefined]),
  ];
  const dives: DiveDeckPlan["dives"] = [];
  const flights: DiveDeckPlan["flights"] = [];
  for (const [id, d] of places) {
    const item = trip.items[id];
    if (item?.type === "dive" && item.dive) {
      const at = item.dive.siteLocation ?? item.location;
      dives.push({
        itemId: id,
        title: item.title,
        day: d === undefined ? undefined : d + 1,
        date: d === undefined ? undefined : date(d),
        startTime: item.startTime?.padStart(5, "0"),
        site: item.dive.site,
        center: item.dive.center,
        lat: at?.lat,
        lng: at?.lng,
        maxDepthM: item.dive.maxDepthM,
        gas: diveGas(item.dive),
        dives: item.dive.dives,
      });
    }
    const on = d === undefined ? undefined : date(d);
    if (item?.transport?.kind === "flight" && on) {
      flights.push({ date: on, time: item.startTime?.padStart(5, "0"), from: item.transport.from, to: item.transport.to });
    }
  }
  if (!dives.length) return undefined;
  return {
    name: trip.name,
    destination: trip.destination || undefined,
    startDate: trip.startDate,
    endDate: trip.startDate && isoDate(dayDate(trip.startDate, Math.max(0, trip.days.length - 1))),
    flights,
    diveCost: diveCost(trip),
    dives,
  };
}

const MAX_DETAILS = 3000;

/** DiveDeck's Markdown as the plain lines a card shows. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*[*+]\s+/gm, "- ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_DETAILS);
}

/** Closer than this, the dive site is the card's own place. */
const SAME_SPOT_M = 300;
const taskId = (id: string) => `divedeck-${id}`;

function withPrep(trip: Trip, item: Item, card: DiveDeckCard, snap: DiveDeckTrip): DivePrep | undefined {
  const old = item.dive?.prep;
  const byLog = !card.verdict && card.check && (!old || old.first) && !item.dive?.prepRemovedAt ? card.check : undefined;
  if (!card.verdict && !byLog) return old;
  const savedAt = !card.verdict ? "" : card.prep && card.prep.savedAt > card.verdict.savedAt ? card.prep.savedAt : card.verdict.savedAt;
  // A first check gives way to any verdict.
  if (!byLog && ((old && !old.first && old.updatedAt >= savedAt) || (item.dive?.prepRemovedAt ?? "") >= savedAt)) return old;
  const flight = card.date
    ? snap.flights
        .map((f) => [f.date, f.time].filter(Boolean).join(" "))
        .filter((f) => f > `${card.date} ${card.startTime ?? ""}`)
        .sort()[0]
    : undefined;
  const basis = { date: card.date, startTime: card.startTime, site: card.site, maxDepthM: card.maxDepthM, gas: card.gas, dives: card.dives, flight };
  // The card as DiveDeck had it: a change made here since then shows. Without a date it knows nothing of the plan.
  const known = card.date ? Object.fromEntries(Object.entries(basis).filter(([, v]) => v !== undefined)) : prepBasis(trip, item);
  if (!card.verdict) {
    const { status, reasons } = byLog!;
    const first: DivePrep = { status, summary: reasons.join(" "), url: `${snap.url}#card-${item.id}`, updatedAt: old?.updatedAt ?? new Date().toISOString(), first: true, basis: known };
    return old && equal(first, old) ? old : { ...first, updatedAt: new Date().toISOString() };
  }
  return {
    status: card.verdict.status,
    summary: card.verdict.summary || (old?.first ? "" : old?.summary) || "",
    url: `${snap.url}#card-${item.id}`,
    details: card.prep ? plainText(card.prep.markdown) || undefined : old?.details,
    updatedAt: savedAt,
    basis: known,
  };
}

function withLog(dive: DiveDetails, card: DiveDeckCard): DiveLogEntry[] | undefined {
  const before = new Map((dive.log ?? []).flatMap((d) => (d.id ? [[d.id, d]] : [])));
  const logged = card.logged.map((d): DiveLogEntry => {
    // The profile is asked for once.
    const profile = d.profile ? thinProfile(d.profile) : before.get(d.id!)?.profile;
    return { ...d, ...(profile?.length ? { profile } : {}) };
  });
  const own = (dive.log ?? []).filter((d) => !d.id);
  const log = [...logged, ...own];
  return log.length ? log : undefined;
}

/**
 * The trip with what DiveDeck knows filled in – the verdict and preparation, the site's position, the
 * dives as logged, its to-dos and the diving contacts – and the ticks to send back: made here since
 * DiveDeck's list was last seen. The very same trip when there is nothing new.
 */
export function applyDiveDeck(trip: Trip, snap: DiveDeckTrip): { trip: Trip; ticks: { id: string; done: boolean }[]; packed: { name: string; done: boolean }[] } {
  let next = trip;
  for (const card of snap.dives) {
    const item = trip.items[card.itemId];
    if (item?.type !== "dive" || !item.dive) continue;
    const dive: DiveDetails = { ...item.dive };
    const prep = withPrep(trip, item, card, snap);
    if (prep) dive.prep = prep;
    if (!dive.siteLocation && card.at && item.location && haversineM(card.at, item.location) > SAME_SPOT_M) dive.siteLocation = card.at;
    const log = withLog(item.dive, card);
    if (log) dive.log = log;
    else delete dive.log;
    if (!equal(dive, item.dive)) next = { ...next, items: { ...next.items, [item.id]: { ...item, dive } } };
  }

  const ticks: { id: string; done: boolean }[] = [];
  const tasks: Record<string, TripTask> = Object.fromEntries(Object.entries(trip.tasks ?? {}).filter(([, task]) => !task.diveDeck));
  for (const todo of snap.todos) {
    const id = taskId(todo.id);
    const old = trip.tasks?.[id];
    const tickedHere = !!old?.diveDeck && !!old.done !== old.diveDeck.done && !!old.done !== todo.done;
    if (tickedHere) ticks.push({ id: todo.id, done: !!old.done });
    const done = tickedHere ? !!old.done : todo.done;
    // `diveDeck.done` stays what was last seen there until the tick has arrived.
    tasks[id] = { ...old, id, title: todo.text, done, diveDeck: { done: todo.done } };
  }
  if (!equal(tasks, trip.tasks ?? {})) next = { ...next, tasks };

  // An older DiveDeck sends no gear: what is on the list stays.
  const packed: { name: string; done: boolean }[] = [];
  if (snap.bag) {
    const packing: Record<string, PackItem> = Object.fromEntries(Object.entries(trip.packing ?? {}).filter(([, p]) => !p.diveDeck));
    for (const gear of snap.bag) {
      const id = taskId(gear.id);
      const old = trip.packing?.[id];
      const tickedHere = !!old?.diveDeck && !!old.done !== old.diveDeck.done && !!old.done !== gear.packed;
      if (tickedHere) packed.push({ name: gear.name, done: !!old.done });
      const weightG = gear.weightKg ? Math.round(gear.weightKg * 1000) : undefined;
      // A weight changed here is the traveller's own.
      const own = old?.diveDeck && old.weightG !== old.diveDeck.weightG;
      const { weightG: _weight, ...kept } = old ?? { id, group: "dive" as const };
      const weight = own ? old.weightG : weightG;
      packing[id] = { ...kept, label: gear.name, done: tickedHere ? !!old.done : gear.packed, ...(weight ? { weightG: weight } : {}), diveDeck: { done: gear.packed, ...(weightG ? { weightG } : {}) } };
    }
    if (!equal(packing, trip.packing ?? {})) next = { ...next, packing };
  }

  // DiveDeck forgets a sent wish once the card is in the plan it gets.
  for (const wish of snap.wishes ?? []) {
    if (next.items[wish.cardId]) continue;
    const location = wish.lat != null && wish.lng != null ? { lat: wish.lat, lng: wish.lng, ...(wish.location ? { address: wish.location } : {}) } : undefined;
    const item: Item = {
      id: wish.cardId,
      type: "dive",
      title: wish.name,
      ...(location ? { location } : {}),
      ...(wish.notes ? { notes: wish.notes } : {}),
      dive: { dives: 1, gas: "air", site: wish.name, ...(wish.maxDepthM ? { maxDepthM: wish.maxDepthM } : {}) },
    };
    next = { ...next, items: { ...next.items, [item.id]: item }, ideas: [...next.ideas, item.id] };
  }

  const { emergency } = snap;
  if (emergency) {
    const diving = { ...trip.emergency?.diving };
    const source = emergency.source && /^https?:\/\//i.test(emergency.source) ? [{ title: "DiveDeck", url: emergency.source }] : undefined;
    let filled = false;
    if (!diving.hotline && emergency.danPhone) {
      diving.hotline = { name: "DAN", phone: emergency.danPhone };
      filled = true;
    }
    if (!diving.chamber && emergency.chamber && emergency.chamberPhone) {
      diving.chamber = { name: emergency.chamber, phone: emergency.chamberPhone };
      filled = true;
    }
    if (filled) {
      next = { ...next, emergency: { ...next.emergency, diving: { ...diving, sources: diving.sources ?? source, checkedAt: diving.checkedAt ?? emergency.savedAt } } };
    }
  }
  return { trip: next, ticks, packed };
}
