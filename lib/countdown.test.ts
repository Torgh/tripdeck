import { describe, expect, it } from "vitest";
import { countdown, hasCountdown, undatedTodos, withStep } from "./countdown";
import { tripWith } from "./testUtils";
import { ownTasks, todoLabel, tripTodos } from "./todo";
import { copyTrip } from "./tripOps";
import type { Item, Trip } from "./types";

const flight: Item = { id: "f", type: "transport", title: "WAW → DOH", startTime: "14:40", transport: { kind: "flight", bagKg: 25 }, location: { lat: 52, lng: 21 } };
const tour: Item = { id: "t", type: "activity", title: "Tour", booking: { onSite: "600 THB", cash: true, status: "todo", bookBy: "2026-05-28" } };
const trip: Trip = {
  ...tripWith([[flight], [tour]]),
  tasks: {
    a: { id: "a", title: "Buy a SIM card", due: "2026-05-30", createdAt: "1" },
    b: { id: "b", title: "Water the plants", createdAt: "2" },
    late: { id: "late", title: "Dentist", due: "2026-05-10", createdAt: "3" },
    done: { id: "done", title: "Passport photo", done: true, createdAt: "4" },
  },
};
// The trip starts on 2026-06-01.
const now = new Date(2026, 4, 24, 12);

describe("own to-dos", () => {
  it("stand with the rest, by their last day", () => {
    const todos = tripTodos(trip, now);
    expect(todos.map((t) => (t.kind === "task" ? t.task.id : t.kind)).slice(0, 3)).toEqual(["late", "booking", "a"]);
    expect(todos.some((t) => t.kind === "task" && t.task.id === "done")).toBe(false);
    expect(todoLabel(todos[0], "en", now)).toBe("Dentist – by 2026-05-10 – OVERDUE");
  });

  it("list a start time that is still a guess", () => {
    const unsure = tripWith([[{ ...tour, booking: undefined, startTime: "09:00", startUnsure: true }]]);
    expect(tripTodos(unsure, now).map((t) => todoLabel(t))).toContain("Tour (day 1): start time 09:00 not confirmed yet");
  });

  it("come along to a copy of the trip, open and undated", () => {
    const copy = copyTrip({ ...trip, tasks: { ...trip.tasks, ...withStep(trip, "cash", true), dd: { id: "dd", title: "Ask for steel tanks", diveDeck: { done: false } } } }, "Again");
    expect(ownTasks(copy).map((t) => [t.title, t.due, t.done])).toEqual([
      ["Buy a SIM card", undefined, undefined],
      ["Water the plants", undefined, undefined],
      ["Dentist", undefined, undefined],
      ["Passport photo", undefined, undefined],
    ]);
  });
});

describe("countdown", () => {
  it("puts each thing on its day, what is late on today", () => {
    const days = countdown(trip, now);
    expect(days[0]).toMatchObject({ date: "2026-05-24", left: 8 });
    expect(days[0].todos.map((t) => t.kind === "task" && t.task.id)).toEqual(["late"]);
    expect(days.find((d) => d.date === "2026-05-28")?.todos).toHaveLength(1);
    const steps = Object.fromEntries(days.flatMap((d) => d.steps.map((s) => [s.step, d.date])));
    expect(steps).toMatchObject({ forecast: "2026-05-25", cash: "2026-05-29", packing: "2026-05-29", weigh: "2026-05-30", offline: "2026-05-31", "checkin-f": "2026-05-31" });
    expect(days.flatMap((d) => d.steps).find((s) => s.step === "cash")?.label).toContain("600");
    expect(steps).not.toHaveProperty("diveGear");
    expect(undatedTodos(trip, now).some((t) => t.kind === "task" && t.task.id === "b")).toBe(true);
  });

  it("keeps a tick, and drops a step done on a day that is over", () => {
    const ticked = { ...trip, tasks: withStep(trip, "cash", true) };
    const cash = (on: Date) => countdown(ticked, on).flatMap((d) => d.steps).find((s) => s.step === "cash");
    expect(cash(now)?.done).toBe(true);
    expect(cash(new Date(2026, 4, 30, 9))).toBeUndefined();
    // A step is no to-do of one's own.
    expect(ownTasks(ticked)).toHaveLength(4);
    expect(withStep(ticked, "cash", false)).toEqual(trip.tasks);
  });

  it("ends when the trip starts, and needs dates", () => {
    expect(hasCountdown(trip, new Date(2026, 5, 1, 8))).toBe(false);
    expect(countdown(trip, new Date(2026, 5, 1, 8))).toEqual([]);
    expect(countdown({ ...trip, startDate: undefined }, now)).toEqual([]);
  });
});
