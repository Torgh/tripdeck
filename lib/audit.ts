import { computeClockNotes } from "./clock";
import { baggageChecks } from "./baggage";
import { prepChanges } from "./divePrep";
import { computeDiveWarnings } from "./diveSafety";
import { haversineM } from "./geo";
import { entryState } from "./entry";
import { tripBudget } from "./money";
import { waysOf } from "./participants";
import { nightsOf } from "./stays";
import type { DayTimeline } from "./timeline";
import { getLeg } from "./timeline";
import { missingReference } from "./todo";
import { MODE_LABEL, type BookingStatus, type Item, type LatLng, type Trip } from "./types";

/**
 * A check of the whole plan in one go, for Claude (MCP audit_trip) to go through with the traveller:
 * what contradicts itself, what is missing, and what is only estimated. Each finding names its card
 * and, where there is one, the fix.
 *
 * fix: something is wrong or missing and has a clear fix · check: worth a look, it may be right ·
 * info: good to know.
 */
export type AuditLevel = "fix" | "check" | "info";

export interface Finding {
  level: AuditLevel;
  kind:
    | "status-vs-notes"
    | "no-reference"
    | "estimated-leg"
    | "no-arrival"
    | "no-location"
    | "no-currency"
    | "timing"
    | "dive"
    | "clock"
    | "night"
    | "meeting"
    | "baggage"
    | "entry";
  message: string;
  itemId?: string;
  dayIndex?: number;
  /** What would fix it, in terms of the MCP tools. */
  fix?: string;
}

/** Notes that say the booking is still open, in English, Polish and Spanish. */
const NOT_BOOKED = /\b(not (yet )?booked|still to book|to be booked|book (it|them|tickets)|buy tickets)\b|niezarezerw|do zarezerwowania|sin reservar|por reservar/i;
// Not "unconfirmed" or "niepotwierdzone" alone: notes use them for a price or an opening time too.
const NOT_CONFIRMED = /\b(not (yet )?confirmed|awaiting confirmation|waiting for confirmation)\b|jeszcze niepotwierdz|czeka na potwierdzenie|sin confirmar|pendiente de confirmaci/i;
/** …unless they say it is sorted now. */
const DONE = /\b(now confirmed|confirmed on|booked on|paid on)\b|potwierdzon[eya] \d/i;

/** What the notes say about the booking, if anything. */
export function statusFromNotes(notes: string | undefined): Exclude<BookingStatus, "confirmed"> | undefined {
  if (!notes || DONE.test(notes)) return undefined;
  if (NOT_BOOKED.test(notes)) return "todo";
  if (NOT_CONFIRMED.test(notes)) return "pending";
  return undefined;
}

/** Cards one may have to turn up for somewhere else. */
const MEETS = new Set<Item["type"]>(["activity", "dive", "transport"]);
const MEET_IN_NOTES = /\b(meeting point|meet (at|in|up)|pick[- ]?up|punto de encuentro|recogida)\b|zbiórk|odbiór z hotelu|miejsce spotkania/i;
/** Further than this from every pin of the card, a place in its notes is another place. */
const FAR_M = 2000;

/** "10.0912, 99.8345" in the notes. */
function coordinatesIn(notes: string | undefined): LatLng[] {
  return [...(notes ?? "").matchAll(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/g)]
    .map((m) => ({ lat: Number(m[1]), lng: Number(m[2]) }))
    .filter((p) => Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180);
}

export function auditTrip(trip: Trip, timelines: DayTimeline[]): Finding[] {
  const out: Finding[] = [];
  const where = (d?: number) => (d === undefined ? "Ideas" : `day ${d + 1}`);
  const name = (item: Item) => `"${item.title}" [${item.id}]`;
  const located = new Map<string, number | undefined>();
  trip.days.forEach((day, d) => day.itemIds.forEach((id) => located.set(id, d)));
  trip.ideas.forEach((id) => located.set(id, undefined));

  // Notes and booking status that disagree.
  for (const [id, d] of located) {
    const item = trip.items[id];
    if (!item) continue;
    const said = statusFromNotes(item.notes);
    const status = item.booking?.status;
    if (said && status !== said && !(said === "pending" && status === "todo")) {
      out.push({
        level: "fix",
        kind: "status-vs-notes",
        message: `${name(item)} (${where(d)}): the notes say ${said === "todo" ? "it is not booked yet" : "it is not confirmed yet"}, but its status is ${status ?? "not set"}.`,
        itemId: id,
        dayIndex: d,
        fix: `update_item booking.status "${said}" – or, if it is sorted now, update the notes`,
      });
    }
    if (d !== undefined && missingReference(item)) {
      out.push({
        level: "check",
        kind: "no-reference",
        message: `${name(item)} (${where(d)}) is booked${item.booking?.provider ? ` with ${item.booking.provider}` : ""} but has no booking number.`,
        itemId: id,
        dayIndex: d,
        fix: "find it in the confirmation (mail, app) and update_item booking.reference – never guess it; if the confirmation has none, ask the user about booking.no_reference",
      });
    }
    if (d !== undefined && !item.location) {
      out.push({
        level: "fix",
        kind: "no-location",
        message: `${name(item)} (${where(d)}) has no location: no route to it, no pin on the map.`,
        itemId: id,
        dayIndex: d,
        fix: "update_item place_query",
      });
    }
    if (item.type === "transport" && item.transport && item.transport.kind !== "car_rental" && !item.transport.toLocation) {
      out.push({
        level: "fix",
        kind: "no-arrival",
        message: `${name(item)} (${where(d)}) has no arrival place: the next leg starts from where it departs.`,
        itemId: id,
        dayIndex: d,
        fix: "update_item transport.to_place_query (keep kind, from, to and number)",
      });
    }
    if (d !== undefined && !item.meeting && MEETS.has(item.type) && item.transport?.kind !== "flight" && item.notes && MEET_IN_NOTES.test(item.notes)) {
      out.push({
        level: "check",
        kind: "meeting",
        message: `${name(item)} (${where(d)}): the notes speak of a meeting point or a pick-up, but the card has none, so travel times, navigation and reminders go by the card's own place and start.`,
        itemId: id,
        dayIndex: d,
        fix: "read the notes with get_item and set update_item meeting (time, place, place_query)",
      });
    }
    for (const at of coordinatesIn(item.notes)) {
      const known = [item.location, item.meeting?.location, item.dive?.siteLocation, item.transport?.toLocation, item.rental?.returnLocation].filter((p) => !!p);
      if (!known.length || known.some((p) => haversineM(p, at) <= FAR_M)) continue;
      const km = Math.min(...known.map((p) => haversineM(p, at))) / 1000;
      out.push({
        level: "check",
        kind: "meeting",
        message: `${name(item)} (${where(d)}): the notes give the place ${at.lat}, ${at.lng}, ${km.toFixed(1)} km from the card's pin.`,
        itemId: id,
        dayIndex: d,
        fix: "ask which one is right, then update_item lat/lng or meeting.lat/lng",
      });
    }
    if (d !== undefined && item.dive && prepChanges(trip, item).length) {
      out.push({
        level: "check",
        kind: "dive",
        message: `${name(item)} (${where(d)}) was prepared for an older plan; changed since: ${prepChanges(trip, item).join(", ")}.`,
        itemId: id,
        dayIndex: d,
        fix: "prepare the dive again (DiveDeck) and save_dive_prep",
      });
    }
    if (d !== undefined && item.dive?.prep && !item.dive.prep.first && !item.dive.prep.details?.trim()) {
      out.push({
        level: "check",
        kind: "dive",
        message: `${name(item)} (${where(d)}) has only the summary of its dive preparation: on the phone, away from the computer DiveDeck runs on, that is all there is to read.`,
        itemId: id,
        dayIndex: d,
        fix: "read the preparation from DiveDeck (get_trip_plans) and save_dive_prep details with its text",
      });
    }
  }

  // Travel times that are only straight-line estimates, and the timeline's own warnings.
  timelines.forEach((tl, d) => {
    for (const e of tl.entries) {
      const item = trip.items[e.itemId];
      if (!item) continue;
      for (const way of waysOf({ ...tl, entries: [e], back: undefined })) {
        if (!way.fromId || !way.legEstimated || (way.legMin ?? 0) < 1) continue;
        const from = trip.items[way.fromId];
        const leg = getLeg(trip, way.fromId, e.itemId);
        out.push({
          level: "check",
          kind: "estimated-leg",
          message: `Day ${d + 1}: ${from?.title ?? way.fromId} → ${item.title} by ${MODE_LABEL[leg.mode]} is only estimated (~${Math.round(way.legMin!)} min) – no route was found${leg.mode === "TRANSIT" ? " by public transport" : ""}.`,
          itemId: item.id,
          dayIndex: d,
          fix:
            leg.mode === "TRANSIT"
              ? `set_leg ${way.fromId} → ${item.id} DRIVE (taxi), or check the bus or colectivo and keep it`
              : "open the board so it fetches the route, or set_leg another mode",
        });
      }
      for (const issue of e.issues) {
        if (issue.level === "warn") out.push({ level: "check", kind: "timing", message: `Day ${d + 1}, ${name(item)}: ${issue.message}`, itemId: item.id, dayIndex: d });
      }
    }
  });

  for (const [kind, map] of [
    ["dive", computeDiveWarnings(trip, timelines)],
    ["clock", computeClockNotes(trip, timelines)],
  ] as const) {
    for (const [id, issues] of map) {
      const item = trip.items[id];
      for (const issue of issues) {
        if (issue.level !== "warn") continue;
        out.push({ level: "check", kind, message: `${item ? name(item) : id} (${where(located.get(id))}): ${issue.message}`, itemId: id, dayIndex: located.get(id) });
      }
    }
  }

  for (const { item, dayIndex, text } of tripBudget(trip).noCurrency) {
    out.push({
      level: "fix",
      kind: "no-currency",
      message: `${name(item)}: the price "${text}" has no currency, so the budget leaves it out.`,
      itemId: item.id,
      dayIndex,
      fix: 'update_item booking.price with the currency, e.g. "1 500 THB"',
    });
  }

  for (const c of baggageChecks(trip)) {
    if (!c.overG) continue;
    const who = c.who ? `${trip.travellers?.[c.who]?.name}'s ` : "";
    out.push({
      level: "check",
      kind: "baggage",
      message: `${name(c.item)} (${where(c.dayIndex)}): ${who}${c.bag === "hold" ? "checked bag" : "cabin bag"} is ${(c.g / 1000).toFixed(1)} kg, ${(c.overG / 1000).toFixed(1)} kg over the limit.`,
      itemId: c.item.id,
      dayIndex: c.dayIndex,
      fix: "move things to the other bag or leave them out (update_packing), or buy more baggage",
    });
  }

  if (trip.startDate) {
    nightsOf(trip).forEach((n, d) => {
      if (n?.kind === "none") out.push({ level: "fix", kind: "night", message: `Night after day ${d + 1}: nowhere to sleep yet.`, dayIndex: d, fix: "add a stay (add_item type stay, stay_nights)" });
    });
  }

  const entry = entryState(trip);
  if (entry.kind === "none" && trip.startDate) {
    out.push({ level: "info", kind: "entry", message: "Entry rules (visas, arrival forms) not checked yet.", fix: "research them and save_entry_check" });
  }
  if (entry.kind === "stale") {
    out.push({ level: "check", kind: "entry", message: `Entry rules out of date: ${entry.reasons.join(" and ")}.`, fix: "research them again and save_entry_check" });
  }

  const order: Record<AuditLevel, number> = { fix: 0, check: 1, info: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level] || (a.dayIndex ?? 999) - (b.dayIndex ?? 999));
}
