import { describe, expect, it } from "vitest";
import { tripWith } from "./testUtils";
import {
  addItem,
  clearDates,
  containerOfItem,
  copyItem,
  createTrip,
  moveDay,
  moveItem,
  pruneLegs,
  removeItem,
  reorderDay,
  setDates,
  setDayCount,
  touch, copyTrip } from "./tripOps";
import { IDEAS, legKey, type Item } from "./types";

const card = (id: string) => ({ id, title: id, type: "place" }) as unknown as Item;

describe("setDayCount", () => {
  it("adds empty days at the end", () => {
    const trip = tripWith([[card("a")], []]);
    const next = setDayCount(trip, 4);
    expect(next.days).toHaveLength(4);
    expect(next.days.slice(0, 2)).toEqual(trip.days);
    expect(next.days[3].itemIds).toEqual([]);
  });

  it("removes days from the end and moves their cards to Ideas", () => {
    const trip = tripWith([[card("a")], [card("b")], [card("c"), card("d")]]);
    const next = setDayCount(trip, 1);
    expect(next.days).toEqual([trip.days[0]]);
    expect(next.ideas).toEqual(["b", "c", "d"]);
    expect(Object.keys(next.items)).toHaveLength(4);
  });

  it("keeps at least one day", () => {
    expect(setDayCount(tripWith([[], []]), 0).days).toHaveLength(1);
  });
});

describe("createTrip", () => {
  it("starts with empty days, no cards and sensible defaults", () => {
    const trip = createTrip({ name: "Malta", destination: "Malta", startDate: "2026-06-01", days: 3 });
    expect(trip.days.map((d) => d.itemIds)).toEqual([[], [], []]);
    expect(trip.days.every((d) => d.startTime === "09:00")).toBe(true);
    expect(trip).toMatchObject({ ideas: [], items: {}, legs: {}, interests: "", defaultMode: "DRIVE" });
    expect(new Set(trip.days.map((d) => d.id)).size).toBe(3);
  });

  it("keeps at least one day", () => {
    expect(createTrip({ name: "x", destination: "x", startDate: "2026-06-01", days: 0 }).days).toHaveLength(1);
  });
});

describe("addItem", () => {
  it("adds at the end, or at a clamped position", () => {
    const trip = tripWith([[card("a"), card("b")]]);
    const day = trip.days[0].id;
    expect(addItem(trip, card("c"), day).days[0].itemIds).toEqual(["a", "b", "c"]);
    expect(addItem(trip, card("c"), day, 0).days[0].itemIds).toEqual(["c", "a", "b"]);
    expect(addItem(trip, card("c"), day, 99).days[0].itemIds).toEqual(["a", "b", "c"]);
    expect(addItem(trip, card("c"), day, 1).items.c).toEqual(card("c"));
  });

  it("puts the card in Ideas when the container is unknown", () => {
    const next = addItem(tripWith([[]]), card("x"), "no-such-day");
    expect(next.ideas).toEqual(["x"]);
    expect(containerOfItem(next, "x")).toBe(IDEAS);
  });

  it("does not change the original trip", () => {
    const trip = tripWith([[card("a")]]);
    const before = structuredClone(trip);
    addItem(trip, card("b"), trip.days[0].id);
    expect(trip).toEqual(before);
  });
});

describe("moveItem", () => {
  it("moves a card between days and to Ideas, keeping it exactly once", () => {
    const trip = tripWith([[card("a"), card("b")], [card("c")]]);
    const [d1, d2] = trip.days.map((d) => d.id);
    const moved = moveItem(trip, "a", d2, 0);
    expect(moved.days.map((d) => d.itemIds)).toEqual([["b"], ["a", "c"]]);
    expect(containerOfItem(moved, "a")).toBe(d2);

    const toIdeas = moveItem(moved, "c", IDEAS);
    expect(toIdeas.ideas).toEqual(["c"]);
    expect(toIdeas.days.map((d) => d.itemIds)).toEqual([["b"], ["a"]]);
    expect(moveItem(toIdeas, "c", d1, 1).days[0].itemIds).toEqual(["b", "c"]);
  });

  it("reorders within the same day", () => {
    const trip = tripWith([[card("a"), card("b"), card("c")]]);
    expect(moveItem(trip, "c", trip.days[0].id, 0).days[0].itemIds).toEqual(["c", "a", "b"]);
  });
});

describe("removeItem", () => {
  it("removes the card and every leg that touches it", () => {
    const trip = tripWith([[card("a"), card("b"), card("c")]]);
    trip.legs = {
      [legKey("a", "b")]: { mode: "WALK" },
      [legKey("b", "c")]: { mode: "DRIVE" },
      [legKey("a", "c")]: { mode: "BICYCLE" },
    };
    const next = removeItem(trip, "b");
    expect(next.days[0].itemIds).toEqual(["a", "c"]);
    expect(next.items.b).toBeUndefined();
    expect(Object.keys(next.legs)).toEqual([legKey("a", "c")]);
  });
});

describe("moveDay", () => {
  it("moves a whole day with its cards", () => {
    const trip = tripWith([[card("a")], [card("b")], [card("c")]]);
    expect(moveDay(trip, 2, 0).days.map((d) => d.itemIds)).toEqual([["c"], ["a"], ["b"]]);
  });
});

describe("reorderDay", () => {
  const trip = tripWith([[card("a"), card("b"), card("c")]]);
  const day = trip.days[0].id;

  it("applies a permutation of the day's cards", () => {
    expect(reorderDay(trip, day, ["c", "a", "b"]).days[0].itemIds).toEqual(["c", "a", "b"]);
  });

  it.each([
    ["a missing card", ["a", "b"]],
    ["a duplicate", ["a", "a", "b"]],
    ["a card from elsewhere", ["a", "b", "x"]],
  ])("rejects %s", (_, ids) => {
    expect(() => reorderDay(trip, day, ids)).toThrow(/exactly once/);
  });

  it("rejects an unknown day", () => {
    expect(() => reorderDay(trip, "nope", [])).toThrow(/Unknown day/);
  });
});

describe("touch", () => {
  it("bumps updatedAt so sync sees the change", () => {
    const trip = { ...tripWith([[]]), updatedAt: "2000-01-01T00:00:00.000Z" };
    expect(touch(trip).updatedAt > trip.updatedAt).toBe(true);
  });
});

describe("pruneLegs", () => {
  const route = { key: "k", durationSec: 600, distanceM: 5000, polyline: "abc" };

  it("keeps legs between cards that follow each other and forgets routes of the others", () => {
    const trip = tripWith([[card("a"), card("b"), card("c")]]);
    trip.legs = {
      [legKey("a", "b")]: { mode: "DRIVE", auto: true, result: route },
      [legKey("b", "c")]: { mode: "WALK", auto: false, result: route },
      // a and c are no longer next to each other:
      [legKey("a", "c")]: { mode: "DRIVE", auto: true, result: route },
      // c and a neither, but the user picked a ferry there:
      [legKey("c", "a")]: { mode: "FERRY", auto: false, manualMin: 45 },
      [legKey("b", "a")]: { mode: "WALK", auto: false, result: route, error: { key: "k", message: "no route" } },
    };
    const next = pruneLegs(trip);
    expect(next.legs).toEqual({
      [legKey("a", "b")]: trip.legs[legKey("a", "b")],
      [legKey("b", "c")]: trip.legs[legKey("b", "c")],
      [legKey("c", "a")]: { mode: "FERRY", auto: false, manualMin: 45 },
      [legKey("b", "a")]: { mode: "WALK", auto: false },
    });
  });

  it("keeps the leg from the morning's stay to the first card", () => {
    const hotel = { id: "h", title: "Hotel", type: "stay", stay: { nights: 2 } } as unknown as Item;
    const trip = tripWith([[hotel], [card("a")]]);
    trip.legs = { [legKey("h", "a")]: { mode: "DRIVE", auto: true, result: route } };
    expect(pruneLegs(trip)).toBe(trip);
  });

  it("returns the same trip when there is nothing to forget", () => {
    const trip = tripWith([[card("a"), card("b")]]);
    trip.legs = { [legKey("b", "a")]: { mode: "BOAT", auto: false, manualMin: 30 } };
    expect(pruneLegs(trip)).toBe(trip);
  });

  it("treats older legs without `auto` as following the default when they use the trip's mode", () => {
    const trip = tripWith([[card("a"), card("b")]]);
    trip.legs = {
      [legKey("b", "a")]: { mode: trip.defaultMode, result: route },
      [legKey("c", "a")]: { mode: "TRANSIT", result: route },
    };
    expect(pruneLegs(trip).legs).toEqual({ [legKey("c", "a")]: { mode: "TRANSIT" } });
  });
});

describe("early plans with open dates", () => {
  it("creates a trip without dates: no days unless asked, and a rough timing", () => {
    const open = createTrip({ name: "Japan", destination: "Japan", timing: "  spring 2027 " });
    expect(open.startDate).toBeUndefined();
    expect(open.days).toEqual([]);
    expect(open.timing).toBe("spring 2027");
    expect(createTrip({ name: "J", destination: "J", days: 3 }).days).toHaveLength(3);
    // A dated trip has at least one day and no rough timing.
    const dated = createTrip({ name: "J", destination: "J", startDate: "2027-04-01", days: 0, timing: "spring" });
    expect(dated.days).toHaveLength(1);
    expect(dated.timing).toBeUndefined();
  });

  it("sets the dates, keeping the cards and dropping the rough timing", () => {
    const open = { ...tripWith([[card("a")]]), startDate: undefined, timing: "May" };
    const dated = setDates(open, "2027-05-03", 3);
    expect(dated.startDate).toBe("2027-05-03");
    expect(dated.timing).toBeUndefined();
    expect(dated.days).toHaveLength(3);
    expect(dated.days[0].itemIds).toEqual(["a"]);
  });

  it("opens the dates again: the days stay, undated", () => {
    const trip = tripWith([[card("a")], []]);
    const open = clearDates(trip, " autumn ");
    expect(open.startDate).toBeUndefined();
    expect("startDate" in open).toBe(false);
    expect(open.timing).toBe("autumn");
    expect(open.days).toEqual(trip.days);
    expect("timing" in clearDates(trip, " ")).toBe(false);
  });
});

describe("copyTrip", () => {
  it("keeps the plan and leaves the old trip's bookings, dates and money behind", () => {
    const trip = tripWith([
      [
        { id: "h", type: "stay", title: "Hotel", booking: { provider: "Booking.com", reference: "123", price: "€90", status: "confirmed", paid: true } },
        { id: "d", type: "dive", title: "Reef", dive: { dives: 2, gas: "air", prep: { status: "ready", summary: "ok", updatedAt: "x" } }, booking: { status: "todo" } },
      ],
    ]);
    trip.expenses = { e: { id: "e", amount: "€5", kind: "food", createdAt: "x" } };
    trip.legs = { "h>d": { mode: "TRANSIT", result: { key: "k", durationSec: 60, distanceM: 5, transit: [] } } };
    const copy = copyTrip(trip, "Again");
    expect(copy).toMatchObject({ name: "Again", days: trip.days, legs: { "h>d": { mode: "TRANSIT" } } });
    expect(copy.id).not.toBe(trip.id);
    expect(copy.startDate).toBeUndefined();
    expect(copy.expenses).toBeUndefined();
    expect(copy.legs["h>d"].result).toBeUndefined();
    expect(copy.items.h.booking).toEqual({ provider: "Booking.com", price: "€90" });
    expect(copy.items.d.booking).toBeUndefined();
    expect(copy.items.d.dive).toEqual({ dives: 2, gas: "air" });
    expect(trip.items.h.booking?.reference).toBe("123");
  });
});

describe("copyItem", () => {
  it("copies the card without its booking, beside itself on the same day", () => {
    const cafe: Item = { id: "c", type: "food", title: "Café", startTime: "08:00", notes: "n", booking: { reference: "X", price: "10 EUR" } };
    const trip = tripWith([[cafe, { id: "z", type: "place", title: "Z" }], []]);
    const other = copyItem(trip, "c", trip.days[1].id);
    const copy = other.items[other.days[1].itemIds[0]];
    expect(copy).toMatchObject({ title: "Café", startTime: "08:00", notes: "n" });
    expect(copy.id).not.toBe("c");
    expect(copy.booking).toBeUndefined();
    expect(other.items.c).toEqual(cafe);
    const same = copyItem(trip, "c", trip.days[0].id).days[0].itemIds;
    expect([same[0], same[2]]).toEqual(["c", "z"]);
    expect(copyItem(trip, "nope", trip.days[0].id)).toBe(trip);
  });
});
