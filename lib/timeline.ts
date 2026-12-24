import { estimateMinutes, routeKey } from "./geo";
import { translator, type Lang } from "./i18n";
import { defaultModeTo } from "./rentals";
import { tripDayDate } from "./itinerary";
import { formatDayLabel, formatDuration, formatHm, parseHm } from "./time";
import {
  DEFAULT_DURATION_MIN,
  isRoutable,
  headsFor,
  leavesFrom,
  legKey,
  type Item,
  type Leg,
  type OpeningPeriod,
  type RouteResult,
  type Trip,
} from "./types";

export interface Issue {
  level: "warn" | "info";
  message: string;
  /** A one-click way to clear it, when there is an obvious one. */
  fix?: IssueFix;
}

/** What the board's button next to a warning does: start the day earlier, or move the card to another day. */
export interface IssueFix {
  label: string;
  dayStart?: { dayId: string; time: string };
  moveTo?: { dayId: string };
}

export interface TimelineEntry {
  itemId: string;
  /** Id of the item (or base stay) this entry is reached from. */
  fromId?: string;
  legMin?: number;
  /** True when legMin is a straight-line estimate because no route is known yet. */
  legEstimated: boolean;
  /**
   * Minutes after midnight you set off from `fromId` – or, when `arriveBy`, when you must be there:
   * the day's first appointment sets the departure, so the leg is planned backwards from it.
   */
  legAt?: { min: number; arriveBy: boolean };
  /** When to set off at the latest to make this card's fixed time, minutes after midnight; negative is the evening before. */
  leaveBy?: number;
  /** Minutes after midnight of the day. */
  start: number;
  end: number;
  /** A departure without its arrival time: `end` is only the usual length, not to be shown as a fact. */
  openEnd?: boolean;
  fixed: boolean;
  issues: Issue[];
}

export interface DayTimeline {
  dayId: string;
  dayIndex: number;
  /** Undefined while the trip's dates are open. */
  date?: Date;
  /** The stay you wake up in on this day, if any. */
  base?: Item;
  entries: TimelineEntry[];
  travelMin: number;
  endMin: number;
}

/** Lateness tolerated before a fixed-time item is flagged. */
const LATE_TOLERANCE_MIN = 5;
/**
 * …and for a place or a meal with nothing booked (a museum, a walk, lunch), whose time is a plan
 * rather than an appointment: a few minutes later changes nothing.
 */
const SOFT_LATE_TOLERANCE_MIN = 15;

/** A time you can be a few minutes late for: a place or a meal, with no ticket or table booked. */
function softStart(item: Item): boolean {
  if (item.type !== "place" && item.type !== "food") return false;
  const b = item.booking;
  return !b || !(b.status || b.reference?.trim() || b.provider?.trim() || b.price?.trim());
}

/** When to be there, minutes after midnight: the meeting time when it is before the start, else the fixed start. */
export function beThereBy(item: Item): number | undefined {
  const start = parseHm(item.startTime);
  const meet = parseHm(item.meeting?.time);
  return meet !== undefined && (start === undefined || meet < start) ? meet : start;
}

/** At the airport this long before a flight, unless its card says otherwise: bag drop, security, the gate. */
export const AIRPORT_MIN = 120;

/**
 * When you have to be there to make it, minutes after midnight (negative: the evening before): the
 * meeting time, else for a flight its departure less the time at the airport. Changing planes (`from`
 * is a flight too) takes only the time the card itself asks for.
 */
export function dueAt(item: Item, from?: Item): number | undefined {
  const by = beThereBy(item);
  const start = parseHm(item.startTime);
  if (by === undefined || start === undefined || by < start || item.transport?.kind !== "flight") return by;
  return start - (item.transport.airportMin ?? (from?.transport?.kind === "flight" ? 0 : AIRPORT_MIN));
}

/** The end of an entry for people: "?" for a flight whose arrival time is not known yet. */
export const endText = (entry: { end: number; openEnd?: boolean }): string => (entry.openEnd ? "?" : formatHm(entry.end));

/** "leave by 22:45 (the evening before)". */
export function leaveByText(leaveBy: number, lang: Lang): string {
  const t = translator(lang);
  return t("board.leaveBy", { time: formatHm(leaveBy) }) + (leaveBy < 0 ? ` (${t("board.eveningBefore")})` : "");
}

export function durationOf(item: Item): number {
  return Math.max(0, item.durationMin ?? DEFAULT_DURATION_MIN[item.type]);
}

export function getLeg(trip: Trip, fromId: string, toId: string): Leg {
  const leg = trip.legs[legKey(fromId, toId)];
  if (leg && !(leg.auto ?? leg.mode === trip.defaultMode)) return leg;
  return { ...leg, mode: defaultModeTo(trip, toId), auto: true };
}

/**
 * Travel time between two items. Uses the routed result when it matches the current mode and
 * endpoints, the manual duration for ferry/boat/flight legs, and a straight-line estimate otherwise.
 */
export function legMinutes(trip: Trip, from: Item, to: Item): { minutes?: number; estimated: boolean } {
  const leg = getLeg(trip, from.id, to.id);
  const origin = leavesFrom(from);
  const target = headsFor(to);
  const routed = freshRoute(trip, from, to);
  if (!isRoutable(leg.mode)) {
    if (leg.manualMin != null) return { minutes: leg.manualMin, estimated: false };
  } else if (routed) {
    return { minutes: routed.durationSec / 60, estimated: false };
  }
  if (origin && target) {
    return { minutes: estimateMinutes(origin, target, leg.mode), estimated: true };
  }
  return { estimated: true };
}

/**
 * The routed result for a leg when it still matches its mode and endpoints. A public-transport route
 * planned for another time of day still counts until the new one arrives – it beats a straight line.
 */
export function freshRoute(trip: Trip, from: Item, to: Item): RouteResult | undefined {
  const leg = getLeg(trip, from.id, to.id);
  const origin = leavesFrom(from);
  const target = headsFor(to);
  if (!isRoutable(leg.mode) || !origin || !target) return undefined;
  return leg.result?.key === routeKey(leg.mode, origin, target) ? leg.result : undefined;
}

/** The minutes of a ferry, boat or flight leg the user entered between two cards, if there is one. */
export function manualLegMinutes(trip: Trip, fromId: string, toId: string): number | undefined {
  const leg = trip.legs[legKey(fromId, toId)];
  return leg && !isRoutable(leg.mode) ? leg.manualMin : undefined;
}

/**
 * The stay you wake up in on day `dayIndex`: a stay checked in on day i with n nights is the
 * base for days i+1 .. i+n. The latest matching check-in wins.
 */
export function findBase(trip: Trip, dayIndex: number): Item | undefined {
  for (let i = dayIndex - 1; i >= 0; i--) {
    for (const id of [...trip.days[i].itemIds].reverse()) {
      const item = trip.items[id];
      if (item?.type === "stay" && dayIndex <= i + Math.max(1, item.stay?.nights ?? 1)) return item;
    }
  }
  return undefined;
}

const WEEK = 7 * 1440;

/**
 * Whether [startMin, endMin] on `weekday` (0 = Sunday) falls inside an opening period.
 * Returns undefined when opening hours are unknown.
 */
export function isOpenDuring(
  periods: OpeningPeriod[] | undefined,
  weekday: number,
  startMin: number,
  endMin: number,
): boolean | undefined {
  if (!periods?.length) return undefined;
  const s = weekday * 1440 + startMin;
  const e = weekday * 1440 + endMin;
  for (const p of periods) {
    const o = p.open.day * 1440 + p.open.hour * 60 + p.open.minute;
    if (!p.close) return true; // Google encodes "open 24/7" as a single period without close
    let c = p.close.day * 1440 + p.close.hour * 60 + p.close.minute;
    if (c <= o) c += WEEK;
    for (const shift of [-WEEK, 0, WEEK]) {
      if (s >= o + shift && e <= c + shift) return true;
    }
  }
  return false;
}

/** Whether the place opens at all on `weekday`. */
export function opensOn(periods: OpeningPeriod[] | undefined, weekday: number): boolean | undefined {
  if (!periods?.length) return undefined;
  return periods.some((p) => !p.close || p.open.day === weekday);
}

/** The trip's day nearest to `dayIndex` (the later one on a tie) on which the place opens. */
function nearestOpenDay(trip: Trip, dayIndex: number, periods: OpeningPeriod[] | undefined): number | undefined {
  for (let d = 1; d < trip.days.length; d++) {
    for (const i of [dayIndex + d, dayIndex - d]) {
      const date = i >= 0 && i < trip.days.length ? tripDayDate(trip, i) : undefined;
      if (date && opensOn(periods, date.getUTCDay())) return i;
    }
  }
  return undefined;
}

/** A stay that outlasts the trip, or whose nights are already spent at another one. */
function stayIssues(trip: Trip, dayIndex: number, stay: Item, lang: Lang): Issue[] {
  const t = translator(lang);
  const nights = (item: Item) => Math.max(1, item.stay?.nights ?? 1);
  const out: Issue[] = [];
  const last = trip.days.length - 1;
  const possible = Math.max(1, last - dayIndex);
  // An early plan has no end yet.
  if (trip.startDate && nights(stay) > possible) {
    out.push({ level: "warn", message: t("issue.stayTooLong", { nights: nights(stay), possible }) });
  }
  const until = dayIndex + nights(stay);
  for (let i = 0; i <= dayIndex; i++) {
    for (const id of trip.days[i].itemIds) {
      if (id === stay.id) return out;
      const other = trip.items[id];
      if (other?.type !== "stay" || i + nights(other) <= dayIndex) continue;
      // A night on a boat in the middle of a week at a hotel is a plan; ending together or later is a slip.
      const within = i < dayIndex && until < i + nights(other);
      out.push({ level: within ? "info" : "warn", message: t("issue.twoStays", { title: other.title }) });
    }
  }
  return out;
}

/** The day's start when its first card has a fixed time: that decides, not the usual start time. */
export function fixedDayStart(timeline: DayTimeline | undefined): { start: number; leaveBy?: number } | undefined {
  const first = timeline?.entries[0];
  return first?.fixed ? { start: first.start, leaveBy: first.leaveBy } : undefined;
}

export function computeDayTimeline(trip: Trip, dayIndex: number, lang: Lang = "en"): DayTimeline {
  const t = translator(lang);
  const day = trip.days[dayIndex];
  const date = tripDayDate(trip, dayIndex);
  // Without dates there is no weekday yet, so opening hours are not checked.
  const weekday = date?.getUTCDay();
  const base = findBase(trip, dayIndex);
  let cursor = parseHm(day.startTime) ?? 9 * 60;
  let travelMin = 0;
  let prev: Item | undefined = base;
  const entries: TimelineEntry[] = [];

  for (const id of day.itemIds) {
    const item = trip.items[id];
    if (!item) continue;
    const issues: Issue[] = [];
    let legMin: number | undefined;
    let legEstimated = false;
    let fromId: string | undefined;
    const leaveAt = cursor;

    if (prev && prev.id !== item.id) {
      const leg = legMinutes(trip, prev, item);
      legMin = leg.minutes;
      legEstimated = leg.estimated;
      fromId = prev.id;
      if (legMin != null) {
        cursor += legMin;
        travelMin += legMin;
      }
    }

    const due = dueAt(item, prev);
    // With only a meeting time, that is when it starts.
    const fixedStart = parseHm(item.startTime) ?? due;
    let start = cursor;
    if (fixedStart != null && entries.length === 0) {
      // The first appointment of the day sets when you leave, whatever the usual start time.
      start = fixedStart;
    } else if (item.type === "stay") {
      // A stay's time (older cards kept the check-in as a fixed start) is the earliest check-in, not
      // an appointment: arriving later is fine, arriving earlier is worth knowing.
      const checkIn = parseHm(item.stay?.checkIn) ?? fixedStart;
      if (checkIn != null && cursor < checkIn - LATE_TOLERANCE_MIN) {
        issues.push({ level: "info", message: t("issue.beforeCheckIn", { at: formatHm(cursor), checkIn: formatHm(checkIn) }) });
      }
    } else if (fixedStart != null && due != null) {
      if (cursor > due + (softStart(item) ? SOFT_LATE_TOLERANCE_MIN : LATE_TOLERANCE_MIN)) {
        const lateMin = Math.round(cursor - due);
        // Leaving earlier helps only when the delay builds up from the day's start, not from an earlier appointment.
        const dayStart = (parseHm(day.startTime) ?? 9 * 60) - lateMin;
        const fix =
          !entries.some((e) => e.fixed) && dayStart >= 0
            ? { label: t("issue.fixStart", { time: formatHm(dayStart) }), dayStart: { dayId: day.id, time: formatHm(dayStart) } }
            : undefined;
        const airport = due < fixedStart && beThereBy(item) === fixedStart;
        const left = Math.round(fixedStart - cursor);
        issues.push({
          level: "warn",
          message:
            airport && left >= 0
              ? t("issue.lateAirport", { at: formatHm(cursor), left: formatDuration(left, lang), planned: formatDuration(fixedStart - due, lang) })
              : airport
                ? t("issue.late", { at: formatHm(cursor), min: -left, start: formatHm(fixedStart) })
                : t(due < fixedStart ? "issue.lateMeeting" : "issue.late", { at: formatHm(cursor), min: lateMin, start: formatHm(due) }),
          fix,
        });
      }
      start = fixedStart;
    }
    if (item.type === "stay") issues.push(...stayIssues(trip, dayIndex, item, lang));
    if ((item.durationMin ?? 0) < 0) issues.push({ level: "warn", message: t("issue.endsBefore") });
    const end = start + durationOf(item);
    const openEnd = (item.type === "transport" && !!item.startTime && item.durationMin === undefined) || undefined;
    if (openEnd) {
      issues.push({
        level: item.transport?.kind === "flight" ? "warn" : "info",
        message: t("issue.noArrival", { duration: formatDuration(durationOf(item), lang) }),
      });
    }

    const periods = item.place?.openingPeriods;
    if (weekday === undefined) {
      // nothing to check against
    } else if (opensOn(periods, weekday) === false) {
      const open = nearestOpenDay(trip, dayIndex, periods);
      const fix =
        open !== undefined
          ? { label: t("issue.fixMove", { day: formatDayLabel(tripDayDate(trip, open)!, lang) }), moveTo: { dayId: trip.days[open].id } }
          : undefined;
      issues.push({ level: "warn", message: t("issue.closedDay"), fix });
    } else if (fixedStart == null && isOpenDuring(periods, weekday, start, end) === false) {
      issues.push({ level: "warn", message: t("issue.mayBeClosed", { from: formatHm(start), to: formatHm(end) }) });
    }

    // The first appointment of the day is planned backwards: be there by its start.
    const arriveBy = fixedStart != null && entries.length === 0;
    const legAt = fromId ? { min: arriveBy ? (due ?? fixedStart) : leaveAt, arriveBy } : undefined;
    // Rounded down: a few minutes early is fine, a few late is not.
    const setOff = due != null && item.type !== "stay" && legMin != null && legMin >= 1 ? Math.floor((due - legMin) / 5) * 5 : undefined;
    // Only a flight in the small hours is worth leaving for the evening before.
    const leaveBy = setOff !== undefined && (setOff >= 0 || item.transport?.kind === "flight") ? setOff : undefined;
    entries.push({ itemId: id, fromId, legMin, legEstimated, legAt, leaveBy, start, end, openEnd, fixed: fixedStart != null, issues });
    cursor = end;
    prev = item;
  }

  return { dayId: day.id, dayIndex, date, base, entries, travelMin, endMin: cursor };
}

export function computeTripTimeline(trip: Trip, lang: Lang = "en"): DayTimeline[] {
  return trip.days.map((_, i) => computeDayTimeline(trip, i, lang));
}

/** The timelines without what to watch out for: after the trip there is nothing left to put right. */
export function withoutIssues(timelines: DayTimeline[]): DayTimeline[] {
  return timelines.map((day) => ({ ...day, entries: day.entries.map((e) => (e.issues.length ? { ...e, issues: [] } : e)) }));
}
