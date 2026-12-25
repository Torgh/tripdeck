import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tripWith } from "./testUtils";
import { isOverdue, todoLabel, tripTodos } from "./todo";
import type { Item } from "./types";

// Before the test trips (tripWith starts on 2026-06-01): on the way, days that are over drop out.
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 4, 1, 12) }));
afterEach(() => void vi.useRealTimers());

const card = (id: string, status?: "confirmed" | "pending" | "todo"): Item => ({
  id,
  type: "activity",
  title: id,
  booking: status ? { status } : undefined,
});
const stay = (id: string, nights: number): Item => ({ id, type: "stay", title: id, stay: { nights } });

describe("tripTodos", () => {
  it("lists bookings to make or confirm and nights without a bed, in trip order", () => {
    const trip = tripWith([[stay("hotel", 1), card("dives", "pending")], [card("ferry", "todo")], [card("museum", "confirmed")]]);
    trip.items.boat = card("boat", "todo");
    trip.ideas.push("boat");
    expect(tripTodos(trip).map((x) => todoLabel(x))).toEqual([
      "dives (day 1): waiting for confirmation",
      "ferry (day 2): to book",
      "Night after day 2: nowhere to sleep yet",
      "boat (Ideas): to book",
    ]);
  });

  it("puts bookings with a book-by date first, earliest first, among the entry deadlines", () => {
    const by = (item: Item, bookBy: string): Item => ({ ...item, booking: { ...item.booking, bookBy } });
    const trip = tripWith([[stay("hotel", 3), card("dives", "pending")], [by(card("ferry", "todo"), "2027-02-20")], [by(card("tour", "todo"), "2027-01-05")]]);
    trip.entry = {
      passports: ["PL"],
      routeKey: "",
      checkedAt: "",
      countries: [
        {
          code: "MX",
          name: "Mexico",
          summary: "",
          requirements: [
            { level: "action", kind: "form", title: "Tax", dueBy: "2027-02-01" },
            { level: "action", kind: "form", title: "Form" },
          ],
        },
      ],
    } as unknown as NonNullable<typeof trip.entry>;
    const dec20 = new Date(2026, 11, 20, 12);
    expect(tripTodos(trip).map((x) => todoLabel(x, "en", dec20))).toEqual([
      "tour (day 3): to book – by 2027-01-05",
      "Mexico: Tax – by 2027-02-01",
      "ferry (day 2): to book – by 2027-02-20",
      "Mexico: Form",
      "dives (day 1): waiting for confirmation",
    ]);
  });

  it("marks a deadline that has passed", () => {
    const now = new Date(2027, 0, 6, 9); // the morning of 6 Jan
    expect(isOverdue("2027-01-05", now)).toBe(true);
    expect(isOverdue("2027-01-06", now)).toBe(false); // the deadline day itself is still in time
    expect(isOverdue(undefined, now)).toBe(false);
    const tour: Item = { ...card("tour", "todo"), booking: { status: "todo", bookBy: "2027-01-05" } };
    expect(tripTodos(tripWith([[tour]])).map((x) => todoLabel(x, "en", now))).toEqual([
      "tour (day 1): to book – by 2027-01-05 – OVERDUE",
    ]);
  });

  it("stops asking for the booking number when the operator gives none", () => {
    const dives: Item = { ...card("dives", "confirmed"), type: "dive", booking: { status: "confirmed", provider: "The Cenote Guy" } };
    expect(tripTodos(tripWith([[dives]])).map((x) => todoLabel(x))).toEqual(["dives (day 1): no booking number yet"]);
    expect(tripTodos(tripWith([[{ ...dives, booking: { ...dives.booking, noReference: true } }]]))).toEqual([]);
  });

  it("has nothing to do for a booked-up trip", () => {
    expect(tripTodos(tripWith([[stay("hotel", 1), card("dives", "confirmed")], [card("museum")]]))).toEqual([]);
  });

  it("puts nights in a row without a bed in one entry", () => {
    const trip = tripWith([[], [], [stay("hotel", 1)], [], []]);
    expect(tripTodos(trip).map((x) => todoLabel(x))).toEqual([
      "Nights after days 1–2: nowhere to sleep yet",
      "Night after day 4: nowhere to sleep yet",
    ]);
  });
});

describe("during the trip", () => {
  it("leaves out the days that are over, but keeps a stay until its check-out", () => {
    const trip = tripWith([[{ ...stay("hotel", 2), booking: { status: "pending" } }, card("tour", "todo")], [], [card("ferry", "todo")], []]);
    const on = (day: number) => tripTodos(trip, new Date(2026, 5, day, 9)).map((x) => (x.kind === "booking" ? x.item.id : x.kind));
    expect(on(1)).toEqual(["hotel", "tour", "ferry", "night"]);
    expect(on(3)).toEqual(["hotel", "ferry", "night"]);
    expect(on(4)).toEqual([]);
  });
});
