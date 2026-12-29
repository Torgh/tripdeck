import { isWeighed, baggageLimits } from "./baggage";
import { emergencyMissing, hasDives } from "./emergency";
import { translator, type Lang } from "./i18n";
import { localIsoDate } from "./itinerary";
import { formatMoney, tripBudget } from "./money";
import { packingProgress } from "./packing";
import { dayDate, daysBetween, isoDate } from "./time";
import { todoDueBy, tripTodos, type Todo } from "./todo";
import type { Trip, TripTask } from "./types";

/**
 * What the last days before a trip hold: the to-dos on the day they are due, and the usual last steps
 * (packing, cash, check-in) on the day they make sense. Worked out from the plan; only the ticks are kept.
 */
export interface CountdownStep {
  /** Also the key its tick is kept under. */
  step: string;
  icon: string;
  label: string;
  done: boolean;
  /** Which dialog helps with it. */
  open?: "emergency" | "packing" | "budget";
}

export interface CountdownDay {
  /** "YYYY-MM-DD". */
  date: string;
  /** Days left to the start; 0 is the day it starts. */
  left: number;
  todos: Todo[];
  steps: CountdownStep[];
}

/** How many days before the start each step comes up. */
const STEP_DAYS = { emergency: 10, diveGear: 10, forecast: 7, cash: 3, packing: 3, weigh: 2, offline: 1, checkin: 1 } as const;

const tickId = (step: string) => `step-${step}`;

/** The trip's tasks with a step ticked off, or not again. */
export function withStep(trip: Pick<Trip, "tasks">, step: string, done: boolean): Record<string, TripTask> {
  const { [tickId(step)]: _old, ...rest } = trip.tasks ?? {};
  return done ? { ...rest, [tickId(step)]: { id: tickId(step), step, title: step, done } } : rest;
}

/** Whether there is a countdown: a dated trip that has not started. */
export function hasCountdown(trip: Trip, now: Date): boolean {
  return !!trip.startDate && daysBetween(localIsoDate(now), trip.startDate) > 0;
}

/** The days up to the start that hold something, today always first. What is overdue waits today. */
export function countdown(trip: Trip, now: Date, lang: Lang = "en"): CountdownDay[] {
  if (!trip.startDate || !hasCountdown(trip, now)) return [];
  const t = translator(lang);
  const start = trip.startDate;
  const today = localIsoDate(now);
  const days = new Map<string, CountdownDay>();
  const on = (date: string): CountdownDay => {
    const day = date < today ? today : date;
    const found = days.get(day) ?? { date: day, left: daysBetween(day, start), todos: [], steps: [] };
    days.set(day, found);
    return found;
  };
  on(today);
  for (const todo of tripTodos(trip, now)) {
    const due = todoDueBy(todo);
    if (due && due <= start) on(due).todos.push(todo);
  }

  const add = (kind: keyof typeof STEP_DAYS, icon: string, label: string, more: Partial<CountdownStep> = {}, step: string = kind) => {
    const done = !!more.done || !!trip.tasks?.[tickId(step)]?.done;
    const date = isoDate(dayDate(start, -STEP_DAYS[kind]));
    // What was ticked off on a day that is over has nothing more to say.
    if (done && date < today) return;
    on(date).steps.push({ ...more, step, icon, label, done });
  };
  if (emergencyMissing(trip)) add("emergency", "🆘", t("countdown.emergency"), { open: "emergency" });
  if (hasDives(trip)) add("diveGear", "🤿", t("countdown.diveGear"));
  add("forecast", "🌦️", t("countdown.forecast"));
  const cash = tripBudget(trip).cash.map((c) => formatMoney(c.amount, c.currency, lang));
  if (cash.length) add("cash", "💵", t("countdown.cash", { amount: cash.join(" + ") }), { open: "budget" });
  const { done, total } = packingProgress(trip);
  add("packing", "🧳", total ? `${t("countdown.packing")} (${t("packing.progress", { done, total })})` : t("countdown.packing"), { open: "packing", done: total > 0 && done === total });
  if (baggageLimits(trip).length) add("weigh", "⚖️", t(isWeighed(trip) ? "countdown.weigh" : "countdown.weighFirst"), { open: "packing" });
  add("offline", "📱", t("countdown.offline"));
  for (const id of trip.days[0]?.itemIds ?? []) {
    const item = trip.items[id];
    if (item?.transport?.kind === "flight") add("checkin", "✈️", t("countdown.checkin", { title: item.title }), {}, `checkin-${id}`);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** The to-dos no day claims: they have no deadline, or one after the start. */
export function undatedTodos(trip: Trip, now: Date): Todo[] {
  return tripTodos(trip, now).filter((todo) => {
    const due = todoDueBy(todo);
    return !due || (!!trip.startDate && due > trip.startDate);
  });
}
