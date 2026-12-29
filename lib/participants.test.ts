import { describe, expect, it } from "vitest";
import { computeDiveWarnings } from "./diveSafety";
import { spareTimes } from "./ideaFit";
import { buildLayers, PERSON_COLORS } from "./mapLayers";
import { tripBudget, tripSpending } from "./money";
import { canSplit, dayFor, orderLanes, participantsOf, shownOrder, stretchesOf, waysOf, whoText } from "./participants";
import { isTravellerUsed, tripSplit } from "./split";
import { nightsOf } from "./stays";
import { tripWith } from "./testUtils";
import { computeDayTimeline, computeTripTimeline, fixedDayStart } from "./timeline";
import { pruneLegs } from "./tripOps";
import { legKey, type Item, type Trip } from "./types";

const people = { a: { id: "a", name: "Ala" }, t: { id: "t", name: "Tomek" } };
const at = (lat: number, lng = 0) => ({ lat, lng });
const card = (id: string, more: Partial<Item> = {}): Item => ({ id, type: "place", title: id, durationMin: 60, ...more });
const group = (days: Item[][], more: Partial<Trip> = {}): Trip => ({ ...tripWith(days), travellers: people, ...more });
const leg = (trip: Trip, from: string, to: string, min: number) => (trip.legs[legKey(from, to)] = { mode: "BOAT", manualMin: min });

/** Ala: yoga; Tomek: a dive trip; both meet for lunch at 13:00. */
function apart(): Trip {
  const trip = group([
    [
      card("yoga", { who: ["a"], startTime: "08:30" }),
      card("dive", { type: "dive", who: ["t"], startTime: "07:30", durationMin: 300, dive: { dives: 2, gas: "air" } }),
      card("lunch", { type: "food", startTime: "13:00" }),
      card("walk"),
    ],
  ]);
  leg(trip, "yoga", "lunch", 20);
  leg(trip, "dive", "lunch", 8);
  leg(trip, "lunch", "walk", 10);
  return trip;
}

describe("participantsOf", () => {
  it("is everybody unless only some of the travellers are named", () => {
    const trip = apart();
    expect(participantsOf(trip, card("x"))).toBeUndefined();
    expect(participantsOf(trip, card("x", { who: ["t", "a"] }))).toBeUndefined();
    expect(participantsOf(trip, card("x", { who: ["gone"] }))).toBeUndefined();
    expect(participantsOf(trip, card("x", { who: ["t", "gone"] }))).toEqual(["t"]);
    expect(whoText(trip, ["t"])).toBe("Tomek");
  });

  it("does not split stays and rentals, nor a trip of one", () => {
    expect(participantsOf(apart(), card("x", { type: "stay", who: ["a"] }))).toBeUndefined();
    expect(canSplit({ travellers: { a: people.a } })).toBe(false);
    expect(participantsOf({ travellers: { a: people.a } }, card("x", { who: ["a"] }))).toBeUndefined();
  });
});

describe("a day the group splits up", () => {
  it("runs each part on its own and meets at the shared card", () => {
    const tl = computeDayTimeline(apart(), 0);
    const by = Object.fromEntries(tl.entries.map((e) => [e.itemId, e]));
    expect([by.yoga.start, by.dive.start, by.lunch.start, by.walk.start]).toEqual([510, 450, 780, 850]);
    expect(by.yoga.who).toEqual(["a"]);
    // The dive ends at 12:30, 8 min away; yoga at 9:30, 20 min away.
    expect(by.lunch.ways?.map((w) => [w.who, w.fromId, w.at, w.spareMin])).toEqual([
      [["t"], "dive", 758, 22],
      [["a"], "yoga", 590, 190],
    ]);
    expect(by.lunch.fromId).toBe("dive");
    expect(by.lunch.issues).toEqual([]);
    expect(by.walk.ways).toBeUndefined();
    expect(tl.travelMin).toBe(30);
    expect(fixedDayStart(tl)).toEqual({ start: 450 });
  });

  it("does not depend on whose cards come first", () => {
    const trip = apart();
    trip.days[0].itemIds = ["dive", "yoga", "lunch", "walk"];
    const lunch = computeDayTimeline(trip, 0).entries.find((e) => e.itemId === "lunch")!;
    expect(lunch.fromId).toBe("dive");
    expect(lunch.ways).toHaveLength(2);
  });

  it("says who is late", () => {
    const trip = apart();
    trip.items.dive.durationMin = 360;
    const lunch = computeDayTimeline(trip, 0).entries.find((e) => e.itemId === "lunch")!;
    expect(lunch.issues[0].message).toMatch(/^Tomek: /);
  });

  it("lets somebody free all morning start the day with the shared card", () => {
    const trip = apart();
    trip.items.hotel = card("hotel", { type: "stay", stay: { nights: 2 } });
    trip.days = [{ id: "d0", itemIds: ["hotel"], startTime: "09:00" }, { ...trip.days[0], itemIds: ["dive", "lunch"] }];
    leg(trip, "hotel", "lunch", 30);
    const tl = computeDayTimeline(trip, 1);
    const lunch = tl.entries.find((e) => e.itemId === "lunch")!;
    expect(lunch.ways?.[1]).toMatchObject({ who: ["a"], fromId: "hotel", leaveBy: 750, legAt: { min: 780, arriveBy: true } });
    expect(lunch.issues).toEqual([]);
  });

  it("shows one person's day with their own ways", () => {
    const tl = computeDayTimeline(apart(), 0);
    const ala = dayFor(tl, "a");
    expect(ala.entries.map((e) => [e.itemId, e.fromId, e.legMin])).toEqual([["yoga", undefined, undefined], ["lunch", "yoga", 20], ["walk", "lunch", 10]]);
    expect(ala.travelMin).toBe(30);
    expect(dayFor(tl, undefined)).toBe(tl);
  });

  it("keeps the routes of everybody", () => {
    const trip = apart();
    expect(waysOf(computeDayTimeline(trip, 0)).filter((w) => w.fromId).map((w) => `${w.fromId}>${w.itemId}`)).toEqual(["dive>lunch", "yoga>lunch", "lunch>walk"]);
    trip.legs[legKey("yoga", "lunch")] = { mode: "WALK", auto: true, result: { key: "k", durationSec: 60, distanceM: 10 } };
    trip.legs[legKey("yoga", "dive")] = { mode: "WALK", auto: true, result: { key: "k", durationSec: 60, distanceM: 10 } };
    expect(Object.keys(pruneLegs(trip).legs)).not.toContain("yoga>dive");
    expect(Object.keys(pruneLegs(trip).legs)).toContain("yoga>lunch");
  });

  it("takes each of them back to the stay from where they are", () => {
    const trip = group([
      [card("hotel", { type: "stay", stay: { nights: 1 }, location: at(0) }), card("bar", { who: ["a"], location: at(0.1) }), card("club", { who: ["t"], durationMin: 200, location: at(0.2) })],
    ]);
    const { back } = computeDayTimeline(trip, 0);
    expect(back?.ways?.map((w) => [w.who, w.fromId])).toEqual([[["t"], "club"], [["a"], "bar"]]);
    expect(dayFor(computeDayTimeline(trip, 0), "a").back?.fromId).toBe("bar");
    trip.days[0].itemIds = ["hotel", "bar"];
    const alone = computeDayTimeline(trip, 0);
    expect(alone.back?.who).toEqual(["a"]);
    expect(dayFor(alone, "t").back).toBeUndefined();
  });
});

describe("lanes", () => {
  it("groups a stretch by person and leaves shared cards between them", () => {
    const trip = group([[card("a1", { who: ["a"] }), card("t1", { who: ["t"] }), card("a2", { who: ["a"] }), card("x"), card("a3", { who: ["a"] })]]);
    expect(stretchesOf(trip, trip.days[0].itemIds)).toEqual([
      { kind: "apart", lanes: [{ who: ["a"], itemIds: ["a1", "a2"] }, { who: ["t"], itemIds: ["t1"] }] },
      { kind: "together", itemIds: ["x"] },
      { kind: "apart", lanes: [{ who: ["a"], itemIds: ["a3"] }] },
    ]);
    expect(orderLanes(trip).days[0].itemIds).toEqual(["a1", "a2", "t1", "x", "a3"]);
  });

  it("never changes anybody's own order", () => {
    const c = { id: "c", name: "Celina" };
    const trip = group([[card("a1", { who: ["a"] }), card("at", { who: ["a", "t"] }), card("a2", { who: ["a"] }), card("c1", { who: ["c"] })]], { travellers: { ...people, c } });
    expect(shownOrder(trip, trip.days[0].itemIds)).toEqual(["a1", "at", "a2", "c1"]);
    expect(orderLanes(trip)).toBe(trip);
  });
});

describe("costs, dives and nights of a split group", () => {
  const balances = (trip: Trip) => {
    const budget = tripBudget(trip);
    return tripSplit(trip, budget, tripSpending(trip, budget))!.balances.map((b) => b.share);
  };

  it("shares a booking among those who take part, unless everybody does", () => {
    const trip = apart();
    trip.items.dive.booking = { price: "€100", paid: true, paidBy: "a" };
    expect(balances(trip)).toEqual([0, 100]);
    // Ala joins on the second day of the same booking.
    trip.items.yoga.booking = { partOf: "dive" };
    expect(balances(trip)).toEqual([50, 50]);
    delete trip.items.yoga.booking;
    trip.items.dive.booking.sharedByAll = true;
    expect(balances(trip)).toEqual([50, 50]);
    expect(isTravellerUsed(trip, "t")).toBe(true);
  });

  it("warns about flying only those who dived", () => {
    const flight = (who?: string[]) => card("flight", { type: "transport", transport: { kind: "flight" }, startTime: "20:00", durationMin: 60, who });
    const trip = apart();
    trip.items.flight = flight(["a"]);
    trip.days[0].itemIds.push("flight");
    expect(computeDiveWarnings(trip, computeTripTimeline(trip)).get("flight")).toBeUndefined();
    trip.items.flight = flight(["t"]);
    expect(computeDiveWarnings(trip, computeTripTimeline(trip)).get("flight")?.[0].message).not.toMatch(/Tomek/);
    trip.items.flight = flight();
    expect(computeDiveWarnings(trip, computeTripTimeline(trip)).get("flight")?.[0].message).toMatch(/^Tomek: /);
  });

  it("still needs a bed when only one of them travels through the night", () => {
    const night = card("night", { type: "transport", transport: { kind: "flight" }, startTime: "23:00", durationMin: 600 });
    expect(nightsOf(group([[night], []]))[0].kind).toBe("transport");
    expect(nightsOf(group([[{ ...night, who: ["a"] }], []]))[0].kind).toBe("none");
  });

  it("offers ideas close by to whoever waits", () => {
    const trip = apart();
    trip.items.yoga.location = at(0);
    trip.items.cafe = card("cafe", { location: at(0.01) });
    trip.items.far = card("far", { location: at(1) });
    trip.ideas = ["far", "cafe"];
    expect(spareTimes(trip, computeDayTimeline(trip, 0)).map((s) => [s.who, s.min, s.afterId, s.meetId, s.ideas.map((i) => i.item.id)])).toEqual([
      [["a"], 190, "yoga", "lunch", ["cafe"]],
    ]);
  });

  it("draws everybody's way in their own colour, and one person's alone", () => {
    const trip = apart();
    ["yoga", "dive", "lunch", "walk"].forEach((id, i) => (trip.items[id].location = at(i)));
    const day = trip.days[0].id;
    const color = (from: string) => buildLayers(trip, day).lines.find((l) => l.key.includes(`-${from}-`))?.color;
    expect([color("yoga"), color("dive")]).toEqual([PERSON_COLORS[0], PERSON_COLORS[1]]);
    expect(PERSON_COLORS).not.toContain(color("lunch"));
    expect(buildLayers(trip, day, undefined, "a").markers.map((m) => m.key)).toEqual(["yoga", "lunch", "walk"]);
  });
});
