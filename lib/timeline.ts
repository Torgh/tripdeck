import { estimateMetres, estimateMinutes, haversineM, routeKey } from "./geo";
import { translator, type Lang } from "./i18n";
import { defaultModeTo } from "./rentals";
import { tripDayDate } from "./itinerary";
import { participantsOf, whoText } from "./participants";
import { formatDayLabel, formatDistance, formatDuration, formatHm, parseHm } from "./time";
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
  /** Minutes spent getting out of the airport before the way here starts. */
  exitMin?: number;
  /** When to be there at the latest for a fixed time (`dueAt`), minutes after midnight of the day. */
  due?: number;
  /** Minutes added to the card's own times: 1440 for one meant after midnight ("01:00" at the end of the day). */
  shift?: number;
  fixed: boolean;
  /** The travellers (ids) it is for, when not everybody goes. */
  who?: string[];
  /** The first thing somebody does that day, on a day the group splits up. */
  opens?: boolean;
  /**
   * When people come from different places: each one's way here, the last to arrive first (the entry's
   * own way is that one). Missing when everybody who goes comes from the same place.
   */
  ways?: Arrival[];
  issues: Issue[];
}

/** How some of the group get to a card, or back to the stay. */
export interface Arrival extends Pick<TimelineEntry, "fromId" | "legMin" | "legEstimated" | "legAt" | "leaveBy" | "exitMin"> {
  who: string[];
  /** When they arrive, minutes after midnight of the day. */
  at: number;
  /** Minutes to spare before the card starts, for those who could come sooner. */
  spareMin: number;
}

export interface DayTimeline {
  dayId: string;
  dayIndex: number;
  /** Undefined while the trip's dates are open. */
  date?: Date;
  /** The stay you wake up in on this day, if any. */
  base?: Item;
  entries: TimelineEntry[];
  /** The way back to the stay you sleep in, after the day's last card; its `itemId` is the stay. */
  back?: TimelineEntry;
  /** With the way back; on a day the group splits up, of whoever is on the road the longest. */
  travelMin: number;
  /** When the plan ends, before the way back. */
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

/** From landing to leaving the airport: passports, bags, the way out – unless the flight's card says otherwise. */
export const AIRPORT_EXIT_MIN = 45;

/** Minutes between landing and setting off for `to`; none when changing planes. */
function exitMinutes(from: Item, to: Item): number {
  if (from.transport?.kind !== "flight" || to.transport?.kind === "flight") return 0;
  return from.transport.exitMin ?? AIRPORT_EXIT_MIN;
}

/** Fixed times before this, on a card after the day's others, mean the small hours that follow the evening. */
const SMALL_HOURS_MIN = 5 * 60;
const NOON_MIN = 12 * 60;
const DAY_MIN = 1440;

/** 1440 for a fixed time meant after midnight: late at night after the evening, or once a journey landed past midnight. */
function nightShift(due: number, cursor: number, crossedMidnight: boolean): number {
  const night = due < SMALL_HOURS_MIN && cursor >= NOON_MIN;
  const landed = cursor >= DAY_MIN && crossedMidnight;
  return night || landed ? DAY_MIN : 0;
}

/** Leaving the stay you woke up in for good later than its check-out time. */
function lateCheckOut(trip: Trip, dayIndex: number, base: Item | undefined, leaves: number, lang: Lang): Issue | undefined {
  const by = parseHm(base?.stay?.checkOut);
  if (!base || by === undefined || leaves <= by || !leavesForGood(trip, dayIndex, base)) return undefined;
  return { level: "info", message: translator(lang)("issue.lateCheckOut", { title: base.title, by: formatHm(by), leaves: formatHm(leaves) }) };
}

/** Whether the stay you wake up in on `dayIndex` is not where you sleep that night. */
export function leavesForGood(trip: Trip, dayIndex: number, base: Item): boolean {
  const tonight = findBase(trip, dayIndex + 1);
  // Two bookings in a row at one hotel: the bags stay.
  return tonight?.title.trim().toLowerCase() !== base.title.trim().toLowerCase();
}

/** Closer than this the day ends where you sleep. */
const AT_THE_STAY_M = 100;

/** From the day's last card back to the stay you sleep in; none after a night journey, or when the day ends there. */
function wayBack(trip: Trip, dayIndex: number, last: Item | undefined, endMin: number): TimelineEntry | undefined {
  const stay = findBase(trip, dayIndex + 1);
  if (!last || !stay || last.id === stay.id || last.type === "stay") return undefined;
  // The night was spent on the way.
  if (last.type === "transport" && endMin >= DAY_MIN + SMALL_HOURS_MIN) return undefined;
  const origin = leavesFrom(last);
  const target = headsFor(stay);
  if (!origin || !target || haversineM(origin, target) < AT_THE_STAY_M) return undefined;
  const { minutes, estimated } = legMinutes(trip, last, stay);
  if (minutes === undefined) return undefined;
  const exitMin = exitMinutes(last, stay);
  const leaves = endMin + exitMin;
  const at = leaves + minutes;
  return {
    itemId: stay.id,
    fromId: last.id,
    legMin: minutes,
    legEstimated: estimated,
    legAt: { min: leaves, arriveBy: false },
    exitMin: exitMin || undefined,
    start: at,
    end: at,
    fixed: false,
    issues: [],
  };
}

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
  return { ...leg, mode: defaultModeTo(trip, toId, fromId), auto: true };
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

/** How far a leg is, as text: "9.4 km", or "~300 m" from a straight line until its route is known. */
export function legDistance(trip: Trip, from: Item, to: Item, lang: Lang): string | undefined {
  const routed = freshRoute(trip, from, to);
  if (routed) return routed.distanceM > 0 ? formatDistance(routed.distanceM, lang) : undefined;
  const origin = leavesFrom(from);
  const target = headsFor(to);
  // How far a ferry or a flight goes is not ours to guess.
  if (!origin || !target || !isRoutable(getLeg(trip, from.id, to.id).mode)) return undefined;
  const metres = estimateMetres(origin, target);
  return `~${formatDistance(metres < 1000 ? Math.max(50, Math.round(metres / 50) * 50) : metres, lang)}`;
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
/** Their fixed time is a check-in, a pick-up or a departure, not a visit within the opening hours. */
const TIMED_BY_DESK = new Set<Item["type"]>(["stay", "transport"]);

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

/** The place's opening hours on `weekday`: "09:00–16:45" each, empty when closed; undefined when unknown. */
export function hoursOn(periods: OpeningPeriod[] | undefined, weekday: number): string[] | "24h" | undefined {
  if (!periods?.length) return undefined;
  if (periods.some((p) => !p.close)) return "24h";
  const clock = (p: OpeningPeriod["open"]) => formatHm(p.hour * 60 + p.minute);
  return periods
    .filter((p) => p.open.day === weekday)
    .sort((a, b) => a.open.hour * 60 + a.open.minute - (b.open.hour * 60 + b.open.minute))
    .map((p) => `${clock(p.open)}–${clock(p.close!)}`);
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

/** The day's start when its first card (everybody's first one, when apart) has a fixed time: that decides, not the usual start time. */
export function fixedDayStart(timeline: DayTimeline | undefined): { start: number } | undefined {
  const opening = timeline?.entries.filter((e) => e.opens) ?? [];
  const first = opening.length ? opening : (timeline?.entries.slice(0, 1) ?? []);
  return first.length && first.every((e) => e.fixed) ? { start: Math.min(...first.map((e) => e.start)) } : undefined;
}

/** Where one part of the group is in the day: everybody on most days, one traveller each once they split up. */
interface Track {
  /** Undefined for the whole group. */
  person?: string;
  cursor: number;
  prev?: Item;
  crossedMidnight: boolean;
  /** Has done something already that day. */
  started: boolean;
  /** …at a fixed time. */
  hadFixed: boolean;
  travelMin: number;
}

/** People coming to a card from the same place at the same time. */
interface Party {
  tracks: Track[];
  prev?: Item;
  exitMin: number;
  leaveAt: number;
  legMin?: number;
  legEstimated: boolean;
  fromId?: string;
  at: number;
}

/** The tracks by where they come from, the last to arrive first; somebody whose day starts here is never late. */
function partiesTo(trip: Trip, item: Item, tracks: Track[]): Party[] {
  const parties: Party[] = [];
  for (const track of tracks) {
    const same = parties.find((p) => p.tracks[0].cursor === track.cursor && p.prev?.id === track.prev?.id && p.tracks[0].started === track.started);
    if (same) {
      same.tracks.push(track);
      continue;
    }
    const { prev } = track;
    const moves = !!prev && prev.id !== item.id;
    const exitMin = moves ? exitMinutes(prev, item) : 0;
    const leaveAt = track.cursor + exitMin;
    const leg = moves ? legMinutes(trip, prev, item) : undefined;
    parties.push({
      tracks: [track],
      prev,
      exitMin,
      leaveAt,
      legMin: leg?.minutes,
      legEstimated: leg?.estimated ?? false,
      fromId: moves ? prev.id : undefined,
      at: leaveAt + (leg?.minutes ?? 0),
    });
  }
  const timed = item.type !== "stay" && dueAt(item) !== undefined;
  return parties.sort((a, b) => (timed ? Number(b.tracks[0].started) - Number(a.tracks[0].started) : 0) || b.at - a.at);
}

export function computeDayTimeline(trip: Trip, dayIndex: number, lang: Lang = "en"): DayTimeline {
  const t = translator(lang);
  const day = trip.days[dayIndex];
  const date = tripDayDate(trip, dayIndex);
  // Without dates there is no weekday yet, so opening hours are not checked.
  const weekday = date?.getUTCDay();
  const base = findBase(trip, dayIndex);
  const dayStarts = parseHm(day.startTime) ?? 9 * 60;
  const split = day.itemIds.some((id) => trip.items[id] && participantsOf(trip, trip.items[id]));
  const tracks = (split ? Object.keys(trip.travellers ?? {}) : [undefined]).map(
    (person): Track => ({ person, cursor: dayStarts, prev: base, crossedMidnight: false, started: false, hadFixed: false, travelMin: 0 }),
  );
  const entries: TimelineEntry[] = [];

  for (const id of day.itemIds) {
    const item = trip.items[id];
    if (!item) continue;
    const issues: Issue[] = [];
    const who = participantsOf(trip, item);
    const going = who ? tracks.filter((track) => who.includes(track.person!)) : tracks;
    const parties = partiesTo(trip, item, going);
    // The last to arrive decides when it can start and whether it is late.
    const { prev, exitMin, legMin, legEstimated, fromId, leaveAt, at: cursor } = parties[0];
    const { cursor: planned, crossedMidnight, started, hadFixed } = parties[0].tracks[0];
    const first = !started;

    const dueToday = dueAt(item, prev);
    // With only a meeting time, that is when it starts.
    const startToday = parseHm(item.startTime) ?? dueToday;
    // A stay's time is the earliest check-in, any time after it is fine.
    const shift = startToday != null && !first && item.type !== "stay" ? nightShift(startToday, planned, crossedMidnight) : 0;
    const due = dueToday != null ? dueToday + shift : undefined;
    const fixedStart = startToday != null ? startToday + shift : undefined;
    let start = cursor;
    if (fixedStart != null && first) {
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
        const dayStart = dayStarts - lateMin;
        const fix =
          !hadFixed && dayStart >= 0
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
    // Which of them is late, when they come from different places.
    const lateOnes = parties.length > 1 ? whoText(trip, parties[0].tracks.map((track) => track.person!)) : undefined;
    if (lateOnes) for (const issue of issues) if (issue.level === "warn") issue.message = `${lateOnes}: ${issue.message}`;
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

    if (first && legMin != null) {
      const late = lateCheckOut(trip, dayIndex, base, Math.floor(((due ?? start) - legMin) / 5) * 5, lang);
      if (late) issues.push(late);
    }
    // Landed after midnight with more to do: that belongs to the next day.
    const tomorrow = trip.days[dayIndex + 1];
    if (start >= DAY_MIN && tomorrow && crossedMidnight && item.type !== "stay" && item.type !== "transport") {
      const name = tripDayDate(trip, dayIndex + 1);
      issues.push({
        level: "info",
        message: t("issue.afterMidnight", { at: formatHm(start - DAY_MIN) }),
        fix: { label: t("issue.fixMove", { day: name ? formatDayLabel(name, lang) : t("common.day", { day: dayIndex + 2 }) }), moveTo: { dayId: tomorrow.id } },
      });
    }

    const periods = item.place?.openingPeriods;
    // A ticket for an evening visit knows better than the usual hours; how long a visit takes is a guess until set.
    const ticket = fixedStart != null && item.booking?.status === "confirmed";
    const until = fixedStart != null && item.durationMin === undefined ? start : end;
    if (weekday === undefined) {
      // nothing to check against
    } else if (opensOn(periods, (weekday + Math.floor(start / DAY_MIN)) % 7) === false && !(start >= DAY_MIN && isOpenDuring(periods, weekday, start, until))) {
      const open = nearestOpenDay(trip, dayIndex, periods);
      const fix =
        open !== undefined
          ? { label: t("issue.fixMove", { day: formatDayLabel(tripDayDate(trip, open)!, lang) }), moveTo: { dayId: trip.days[open].id } }
          : undefined;
      issues.push({ level: "warn", message: t("issue.closedDay"), fix });
    } else if (!ticket && (fixedStart == null || !TIMED_BY_DESK.has(item.type)) && isOpenDuring(periods, weekday, start, until) === false) {
      issues.push({
        level: "warn",
        message: until > start ? t("issue.mayBeClosed", { from: formatHm(start), to: formatHm(until) }) : t("issue.mayBeClosedAt", { at: formatHm(start) }),
      });
    }

    // Rounded down: a few minutes early is fine, a few late is not.
    const setOffAt = (due: number | undefined, legMin: number | undefined) => {
      const at = due != null && item.type !== "stay" && legMin != null && legMin >= 1 ? Math.floor((due - legMin) / 5) * 5 : undefined;
      // Only a flight in the small hours is worth leaving for the evening before.
      return at !== undefined && (at >= 0 || item.transport?.kind === "flight") ? at : undefined;
    };
    // The first appointment of the day is planned backwards: be there by its start.
    const arriveBy = fixedStart != null && first;
    const legAt = fromId ? { min: arriveBy ? (due ?? fixedStart) : leaveAt, arriveBy } : undefined;
    const leaveBy = setOffAt(due, legMin);
    // Those who wait for the others: they can take their time, and leave to be there when it starts.
    const meetAt = due ?? start;
    const ways =
      parties.length > 1
        ? parties.map((p, i): Arrival => {
            const opening = !p.tracks[0].started;
            return {
              who: p.tracks.map((track) => track.person!),
              fromId: p.fromId,
              legMin: p.legMin,
              legEstimated: p.legEstimated,
              legAt: i === 0 ? legAt : p.fromId ? (opening ? { min: meetAt, arriveBy: true } : { min: p.leaveAt, arriveBy: false }) : undefined,
              leaveBy: i === 0 ? leaveBy : setOffAt(meetAt, p.legMin),
              exitMin: p.exitMin || undefined,
              at: p.at,
              spareMin: Math.max(0, Math.round(meetAt - p.at)),
            };
          })
        : undefined;
    entries.push({
      itemId: id,
      fromId,
      legMin,
      legEstimated,
      legAt,
      leaveBy,
      exitMin: exitMin || undefined,
      due,
      shift: shift || undefined,
      start,
      end,
      openEnd,
      fixed: fixedStart != null,
      ...(who && { who }),
      ...(split && going.some((track) => !track.started) && { opens: true }),
      ...(ways && { ways }),
      issues,
    });
    for (const party of parties) {
      for (const track of party.tracks) {
        track.travelMin += party.legMin ?? 0;
        track.cursor = end;
        track.prev = item;
        track.started = true;
        track.hadFixed ||= fixedStart != null;
        track.crossedMidnight ||= item.type === "transport" && end >= DAY_MIN;
      }
    }
  }

  const back = everybodyBack(trip, dayIndex, tracks);
  const busy = tracks.filter((track) => track.started);
  const endMin = Math.max(...(busy.length ? busy : tracks).map((track) => track.cursor));
  return { dayId: day.id, dayIndex, date, base, entries, back, travelMin: Math.max(...tracks.map((track) => track.travelMin)), endMin };
}

/** The way back of the last to return, with everybody's own (`ways`) when they come from different places. */
function everybodyBack(trip: Trip, dayIndex: number, tracks: Track[]): TimelineEntry | undefined {
  const ways: { back: TimelineEntry; tracks: Track[] }[] = [];
  for (const track of tracks) {
    // Somebody with nothing planned has not left.
    if (!track.started && tracks.length > 1) continue;
    const back = wayBack(trip, dayIndex, track.prev, track.cursor);
    if (!back) continue;
    track.travelMin += back.legMin ?? 0;
    const same = ways.find((w) => w.back.fromId === back.fromId && w.back.end === back.end);
    if (same) same.tracks.push(track);
    else ways.push({ back, tracks: [track] });
  }
  ways.sort((a, b) => b.back.end - a.back.end);
  const last = ways[0]?.back;
  if (!last || ways.length < 2) {
    // Only some go back from there: the others are at the stay already.
    const some = ways[0]?.tracks.length;
    return last && some && some < tracks.length ? { ...last, who: ways[0].tracks.map((track) => track.person!) } : last;
  }
  return {
    ...last,
    ways: ways.map(({ back, tracks }) => ({
      who: tracks.map((track) => track.person!),
      fromId: back.fromId,
      legMin: back.legMin,
      legEstimated: back.legEstimated,
      legAt: back.legAt,
      exitMin: back.exitMin,
      at: back.end,
      spareMin: 0,
    })),
  };
}

export function computeTripTimeline(trip: Trip, lang: Lang = "en"): DayTimeline[] {
  return trip.days.map((_, i) => computeDayTimeline(trip, i, lang));
}

/** The timelines without what to watch out for: after the trip there is nothing left to put right. */
export function withoutIssues(timelines: DayTimeline[]): DayTimeline[] {
  return timelines.map((day) => ({ ...day, entries: day.entries.map((e) => (e.issues.length ? { ...e, issues: [] } : e)) }));
}
