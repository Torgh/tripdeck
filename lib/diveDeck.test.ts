import { describe, expect, it } from "vitest";
import { applyDiveDeck, diveDeckPlan, plainText, type DiveDeckCard, type DiveDeckTrip } from "./diveDeck";
import { prepChanges } from "./divePrep";
import { tripWith } from "./testUtils";
import type { Item, Trip } from "./types";

const dive: Item = { id: "d", type: "dive", title: "Reef", startTime: "9:00", location: { lat: 10.09, lng: 99.83 }, dive: { dives: 2, gas: "nitrox", maxDepthM: 30 } };
const flight: Item = { id: "f", type: "transport", title: "Home", startTime: "14:00", transport: { kind: "flight", from: "USM", to: "BKK" } };
const trip = (): Trip => tripWith([[dive], [flight]]);
const card = (more: Partial<DiveDeckCard> = {}): DiveDeckCard => ({ itemId: "d", date: "2026-06-01", startTime: "09:00", maxDepthM: 30, gas: "nitrox", dives: 2, logged: [], ...more });
const snap = (cards: DiveDeckCard[], more: Partial<DiveDeckTrip> = {}): DiveDeckTrip => ({ url: "http://localhost:3001/trips/t", dives: cards, todos: [], flights: [], ...more });
const verdict = { status: "ready" as const, summary: "Good to go", savedAt: "2026-05-02T10:00:00Z" };

describe("what goes to DiveDeck", () => {
  it("is the dives, also in Ideas, and the flights", () => {
    const t = trip();
    t.items.i = { id: "i", type: "dive", title: "Later", dive: { dives: 1, gas: "air", siteLocation: { lat: 1, lng: 2 } } };
    t.ideas.push("i");
    expect(diveDeckPlan(t)).toMatchObject({
      startDate: "2026-06-01",
      endDate: "2026-06-02",
      flights: [{ date: "2026-06-02", time: "14:00", from: "USM", to: "BKK" }],
      dives: [
        { itemId: "d", day: 1, date: "2026-06-01", startTime: "09:00", lat: 10.09, gas: "nitrox" },
        { itemId: "i", lat: 1, lng: 2 },
      ],
    });
  });

  it("says what the diving costs one diver, in one currency only", () => {
    const t = trip();
    expect(diveDeckPlan(t)!.diveCost).toBeNull();
    t.items.d = { ...t.items.d, booking: { price: "3000 THB" } };
    t.travellers = { a: { id: "a", name: "A" }, b: { id: "b", name: "B" } };
    expect(diveDeckPlan(t)!.diveCost).toEqual({ amount: 1500, currency: "THB" });
    t.items.d2 = { ...dive, id: "d2", booking: { price: "50 EUR" } };
    t.days[1].itemIds.push("d2");
    expect(diveDeckPlan(t)!.diveCost).toBeNull();
  });

  it("is nothing for a trip without dives", () => {
    expect(diveDeckPlan(tripWith([[flight]]))).toBeUndefined();
  });
});

describe("what comes from DiveDeck", () => {
  it("leaves the trip alone when there is nothing new", () => {
    const t = trip();
    expect(applyDiveDeck(t, snap([card()])).trip).toBe(t);
    const once = applyDiveDeck(t, snap([card({ verdict })])).trip;
    expect(applyDiveDeck(once, snap([card({ verdict })])).trip).toBe(once);
  });

  it("brings the preparation, and shows when the plan has moved on since", () => {
    const deeper = trip();
    deeper.items.d = { ...dive, dive: { ...dive.dive!, maxDepthM: 38 } };
    const { trip: t } = applyDiveDeck(deeper, snap([card({ verdict, prep: { markdown: "## Limits\n* **30 m**", savedAt: "2026-05-02T11:00:00Z" } })], { flights: [{ date: "2026-06-02", time: "14:00" }] }));
    expect(t.items.d.dive!.prep).toMatchObject({ status: "ready", summary: "Good to go", url: "http://localhost:3001/trips/t#card-d", details: "Limits\n- 30 m", updatedAt: "2026-05-02T11:00:00Z" });
    expect(prepChanges(t, t.items.d)).toEqual(["maxDepthM"]);
  });

  it("shows the first check until there is a verdict, and only once", () => {
    const check = { status: "check" as const, reasons: ["Too deep.", "No nitrox card."] };
    const { trip: t } = applyDiveDeck(trip(), snap([card({ check })]));
    expect(t.items.d.dive!.prep).toMatchObject({ status: "check", summary: "Too deep. No nitrox card.", first: true });
    expect(applyDiveDeck(t, snap([card({ check })])).trip).toBe(t);
    expect(applyDiveDeck(t, snap([card({ check: { status: "ready", reasons: [] } })])).trip.items.d.dive!.prep).toMatchObject({ status: "ready", summary: "", first: true });
    const { prep } = applyDiveDeck(t, snap([card({ check, verdict: { ...verdict, savedAt: "2020-01-01" } })])).trip.items.d.dive!;
    expect(prep).toMatchObject({ status: "ready", summary: "Good to go" });
    expect(prep).not.toHaveProperty("first");
  });

  it("leaves a companion's preparation, and a card it was taken off, without a first check", () => {
    const check = { status: "ready" as const, reasons: [] };
    const t = trip();
    t.items.d = { ...dive, dive: { ...dive.dive!, prepRemovedAt: "2026-05-03T00:00:00Z" } };
    expect(applyDiveDeck(t, snap([card({ check })])).trip).toBe(t);
    t.items.d = { ...dive, dive: { ...dive.dive!, prep: { status: "check", summary: "Ask", updatedAt: "2026-05-04T00:00:00Z" } } };
    expect(applyDiveDeck(t, snap([card({ check })])).trip).toBe(t);
  });

  it("does not bring back an older preparation or one taken off the card", () => {
    const t = trip();
    t.items.d = { ...dive, dive: { ...dive.dive!, prepRemovedAt: "2026-05-03T00:00:00Z" } };
    expect(applyDiveDeck(t, snap([card({ verdict })])).trip).toBe(t);
    const newer = { status: "check" as const, summary: "Saved by Claude", updatedAt: "2026-05-04T00:00:00Z" };
    t.items.d = { ...dive, dive: { ...dive.dive!, prep: newer } };
    expect(applyDiveDeck(t, snap([card({ verdict })])).trip).toBe(t);
  });

  it("puts the diver's gear on the packing list with its weight, and sends ticks back", () => {
    const bag = [{ id: "wing", name: "Wing", weightKg: 4.2, packed: false }, { id: "fins", name: "Fins", packed: true }];
    const t = trip();
    t.packing = { a: { id: "a", label: "Book", group: "other" } };
    const { trip: one, packed } = applyDiveDeck(t, snap([card()], { bag }));
    expect(packed).toEqual([]);
    expect(Object.keys(one.packing!)).toEqual(["a", "divedeck-wing", "divedeck-fins"]);
    expect(one.packing!["divedeck-wing"]).toMatchObject({ label: "Wing", group: "dive", weightG: 4200, done: false });
    expect(applyDiveDeck(one, snap([card()], { bag })).trip).toBe(one);
    // Ticked, weighed and put in the cabin bag here.
    const mine = { ...one, packing: { ...one.packing, "divedeck-wing": { ...one.packing!["divedeck-wing"], done: true, weightG: 4500, cabin: true } } };
    const two = applyDiveDeck(mine, snap([card()], { bag: [{ ...bag[0], weightKg: 4 }] }));
    expect(two.packed).toEqual([{ name: "Wing", done: true }]);
    expect(two.trip.packing).toEqual({ a: t.packing.a, "divedeck-wing": expect.objectContaining({ done: true, weightG: 4500, cabin: true }) });
    // An older DiveDeck says nothing about gear.
    expect(applyDiveDeck(one, snap([card()])).trip).toBe(one);
  });

  it("puts a wished site in Ideas, once", () => {
    const wishes = [{ cardId: "wish-blue-hole", name: "Blue Hole", location: "Dahab", lat: 28.57, lng: 34.54, maxDepthM: 30 }];
    const { trip: t } = applyDiveDeck(trip(), snap([card()], { wishes }));
    expect(t.ideas).toEqual(["wish-blue-hole"]);
    expect(t.items["wish-blue-hole"]).toMatchObject({ type: "dive", title: "Blue Hole", location: { lat: 28.57, address: "Dahab" }, dive: { site: "Blue Hole", maxDepthM: 30 } });
    expect(applyDiveDeck(t, snap([card()], { wishes })).trip).toBe(t);
  });

  it("fills in the site's position only where there is none", () => {
    const at = { lat: 10.2, lng: 99.9 };
    expect(applyDiveDeck(trip(), snap([card({ at })])).trip.items.d.dive!.siteLocation).toEqual(at);
    // The dive is where the card is.
    expect(applyDiveDeck(trip(), snap([card({ at: { lat: 10.0901, lng: 99.83 } })])).trip.items.d.dive!.siteLocation).toBeUndefined();
  });

  it("keeps the logged dives in step, one's own beside them, and a profile it has", () => {
    const t = trip();
    const own = { maxDepthM: 12, durationMin: 30 };
    t.items.d = { ...dive, dive: { ...dive.dive!, log: [own] } };
    const logged = { id: "x", start: "09:12", maxDepthM: 28.4, durationMin: 47 };
    const first = applyDiveDeck(t, snap([card({ logged: [{ ...logged, profile: [[0, 0], [20, 28.4], [47, 0]] }] })])).trip;
    expect(first.items.d.dive!.log).toMatchObject([{ id: "x", profile: [[0, 0], [20, 28.4], [47, 0]] }, own]);
    expect(applyDiveDeck(first, snap([card({ logged: [logged] })])).trip).toBe(first);
    expect(applyDiveDeck(first, snap([card()])).trip.items.d.dive!.log).toEqual([own]);
  });

  it("passes ticks both ways", () => {
    const todo = { id: "t1", text: "Ask for steel tanks", done: false };
    const first = applyDiveDeck(trip(), snap([], { todos: [todo] })).trip;
    const [task] = Object.values(first.tasks!);
    expect(task).toMatchObject({ title: "Ask for steel tanks", done: false });
    // Ticked here: sent, and kept until DiveDeck has it.
    const ticked = { ...first, tasks: { [task.id]: { ...task, done: true } } };
    const sent = applyDiveDeck(ticked, snap([], { todos: [todo] }));
    expect(sent.ticks).toEqual([{ id: "t1", done: true }]);
    expect(sent.trip.tasks![task.id].done).toBe(true);
    const settled = applyDiveDeck(sent.trip, snap([], { todos: [{ ...todo, done: true }] }));
    expect(settled.ticks).toEqual([]);
    // Unticked there.
    expect(applyDiveDeck(settled.trip, snap([], { todos: [todo] })).trip.tasks![task.id].done).toBe(false);
    // Gone there: gone here, one's own stay.
    const withOwn = { ...first, tasks: { ...first.tasks, own: { id: "own", title: "SIM" } } };
    expect(Object.keys(applyDiveDeck(withOwn, snap([])).trip.tasks!)).toEqual(["own"]);
  });

  it("fills in the diving contacts, never over one's own", () => {
    const emergency = { chamber: "Samui", chamberPhone: "+66 1", danPhone: "+39 2", source: "https://example.org", savedAt: "2026-05-01" };
    const t = { ...trip(), emergency: { diving: { hotline: { name: "Mine", phone: "123" } } } };
    expect(applyDiveDeck(t, snap([], { emergency })).trip.emergency!.diving).toMatchObject({ hotline: { name: "Mine" }, chamber: { name: "Samui", phone: "+66 1" } });
  });

  it("turns Markdown into plain lines", () => {
    expect(plainText("# A\n\n\n\n**b** `c` [d](https://x)\n* e")).toBe("A\n\nb c d\n- e");
  });
});
