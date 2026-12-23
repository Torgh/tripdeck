import { describe, expect, it } from "vitest";
import { tripBudget } from "./money";
import { bookingChoices, bookingHolder, bookingParts, withSharedBooking } from "./sharedBooking";
import { tripWith } from "./testUtils";
import { tripTodos } from "./todo";
import { copyTrip, removeItem } from "./tripOps";

const booking = { provider: "Dive centre", reference: "PKG-7", price: "€180", status: "confirmed" as const };
const trip = () =>
  tripWith([
    [{ id: "a", type: "dive", title: "Day one", booking }],
    [{ id: "b", type: "dive", title: "Day two", booking: { partOf: "a", onSite: "€5" } }],
    [
      { id: "c", type: "dive", title: "Day three", booking: { partOf: "a" } },
      { id: "x", type: "place", title: "Museum" },
    ],
  ]);

describe("one booking on several cards", () => {
  it("shows the shared details on each card, the price only on the one that holds it", () => {
    const t = trip();
    expect(withSharedBooking(t, t.items.b).booking).toEqual({
      partOf: "a", provider: "Dive centre", reference: "PKG-7", url: undefined, status: "confirmed", onSite: "€5",
    });
    expect(withSharedBooking(t, t.items.x)).toBe(t.items.x);
    expect(bookingParts(t, "a").map((i) => i.id)).toEqual(["b", "c"]);
  });

  it("counts the price once, for the whole trip, and asks for no number on the other cards", () => {
    const b = tripBudget(trip());
    expect([b.total, b.tripWide, b.byDay]).toEqual([185, 180, [0, 5, 0]]);
    expect(tripTodos(trip()).filter((t) => t.kind === "reference")).toEqual([]);
  });

  it("offers only cards that hold a booking, and never chains them", () => {
    const t = trip();
    expect(bookingChoices(t, "x").map((i) => i.id)).toEqual(["a"]);
    expect(bookingChoices(t, "a")).toEqual([]);
    expect(bookingHolder(t, { ...t.items.x, booking: { partOf: "b" } })).toBeUndefined();
    expect(bookingHolder(t, { ...t.items.x, booking: { partOf: "gone" } })).toBeUndefined();
  });

  it("passes on to the next card when its card is deleted", () => {
    const t = removeItem(trip(), "a");
    expect(t.items.b.booking).toEqual({ ...booking, onSite: "€5" });
    expect(t.items.c.booking).toEqual({ partOf: "b" });
  });

  it("stays shared in a copy of the trip", () => {
    expect(copyTrip(trip(), "Again").items.c.booking).toEqual({ partOf: "a" });
  });
});
