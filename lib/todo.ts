import { entryActions } from "./entry";
import { firstDayAhead, localIsoDate } from "./itinerary";
import { translator, type Lang } from "./i18n";
import { nightsOf } from "./stays";
import type { BookingStatus, EntryCountry, EntryRequirement, Item, ItemType, Trip } from "./types";

/**
 * Something to sort out before the trip: a visa or form to apply for, a booking still to make or
 * confirm, or a night without a bed.
 */
export type Todo =
  | { kind: "entry"; country: EntryCountry; requirement: EntryRequirement }
  | { kind: "booking"; item: Item; status: Exclude<BookingStatus, "confirmed">; dayIndex?: number }
  /** Booked, but the booking number is not on the card yet (e.g. it wasn't in the screenshot). */
  | { kind: "reference"; item: Item; dayIndex: number }
  /** Nights in a row without a bed: `nights` of them, from the one after day `dayIndex`. */
  | { kind: "night"; dayIndex: number; nights: number };

/** Cards whose booking has a number to show at the desk, the gate or the pier. */
const REFERENCED: ItemType[] = ["stay", "transport", "rental", "activity", "dive"];

/** Booked (or bought) but without its booking number – something to look up in the confirmation. */
export function missingReference(item: Item): boolean {
  const b = item.booking;
  if (!b || b.reference?.trim() || b.noReference || !REFERENCED.includes(item.type)) return false;
  if (b.status === "todo" || b.status === "pending") return false;
  // A provider or a price says it was booked somewhere; a bare "confirmed" (a museum) may need no number.
  return !!b.provider?.trim() || !!b.price?.trim();
}

/** The date a to-do has to be done by, if it has one: an entry deadline or a booking's book-by date. */
export function todoDueBy(todo: Todo): string | undefined {
  if (todo.kind === "entry") return todo.requirement.dueBy;
  if (todo.kind === "booking") return todo.item.booking?.bookBy;
  return undefined;
}

/** Whether a deadline ("YYYY-MM-DD") is already behind us by the device's calendar. */
export function isOverdue(dueBy: string | undefined, now: Date = new Date()): boolean {
  return !!dueBy && dueBy < localIsoDate(now);
}

/**
 * What has a deadline first, earliest first (entry formalities, bookings with a book-by date); then
 * the other entry formalities, and in trip order: bookings to make or confirm (Ideas last), booking
 * numbers still to fill in, and nights with nowhere to sleep. Days that are over are left out.
 */
export function tripTodos(trip: Trip, now: Date = new Date()): Todo[] {
  const todos = unsortedTodos(trip, firstDayAhead(trip, now));
  // Array.sort is stable: what has no deadline keeps its order.
  return todos.sort((a, b) => (todoDueBy(a) ?? "9999").localeCompare(todoDueBy(b) ?? "9999"));
}

/** The last day a card is about: a stay until its check-out, a rental until it goes back. */
function lastDay(item: Item, dayIndex: number): number {
  if (item.stay) return dayIndex + Math.max(1, item.stay.nights);
  if (item.rental) return dayIndex + Math.max(1, item.rental.days) - 1;
  return dayIndex;
}

function unsortedTodos(trip: Trip, ahead: number): Todo[] {
  const out: Todo[] = entryActions(trip).map((a) => ({ kind: "entry", ...a }));
  const nights = nightsOf(trip);
  const booking = (id: string, dayIndex?: number) => {
    const item = trip.items[id];
    const status = item?.booking?.status;
    if (item && (status === "pending" || status === "todo")) out.push({ kind: "booking", item, status, dayIndex });
  };
  trip.days.forEach((day, i) => {
    day.itemIds.forEach((id) => {
      const item = trip.items[id];
      if (item && lastDay(item, i) < ahead) return;
      booking(id, i);
      if (item && missingReference(item)) out.push({ kind: "reference", item, dayIndex: i });
    });
    // An early plan's undated days don't need a bed booked yet.
    // One entry for nights in a row: a new trip has all of them open.
    if (trip.startDate && i >= ahead && nights[i]?.kind === "none" && (i === ahead || nights[i - 1]?.kind !== "none")) {
      const until = nights.findIndex((n, j) => j > i && n.kind !== "none");
      out.push({ kind: "night", dayIndex: i, nights: (until < 0 ? nights.length : until) - i });
    }
  });
  trip.ideas.forEach((id) => booking(id));
  return out;
}

export function todoLabel(todo: Todo, lang: Lang = "en", now: Date = new Date()): string {
  const t = translator(lang);
  const late = isOverdue(todoDueBy(todo), now) ? t("todo.overdue") : "";
  if (todo.kind === "entry") {
    const { country, requirement: r } = todo;
    const params = { country: country.name, title: r.title };
    return (r.dueBy ? t("todo.entryBy", { ...params, date: r.dueBy }) : t("todo.entry", params)) + late;
  }
  if (todo.kind === "night") {
    const day = todo.dayIndex + 1;
    return todo.nights > 1 ? t("todo.nights", { from: day, to: day + todo.nights - 1 }) : t("todo.night", { day });
  }
  if (todo.kind === "reference") return t("todo.noReference", { title: todo.item.title, where: t("todo.day", { day: todo.dayIndex + 1 }) });
  const where = todo.dayIndex === undefined ? t("todo.ideas") : t("todo.day", { day: todo.dayIndex + 1 });
  const label = t(todo.status === "todo" ? "todo.toBook" : "todo.pending", { title: todo.item.title, where });
  const by = todo.item.booking?.bookBy;
  return (by ? label + t("todo.by", { date: by }) : label) + late;
}
