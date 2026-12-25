import { describe, expect, it } from "vitest";
import type { MonthClimate } from "./climate";
import { mergeTrips } from "./merge";
import { packingByGroup, packingProgress, packingSuggestions, packLabel, suggestedItem } from "./packing";
import { tripWith } from "./testUtils";
import type { Trip } from "./types";

const month = (over: Partial<MonthClimate>): MonthClimate => ({ month: 6, highC: 20, lowC: 12, rainDays: 3, rainMm: 20, ...over });
const listed = (trip: Trip, packing: Trip["packing"]): Trip => ({ ...trip, packing });

describe("packingSuggestions", () => {
  it("follows the plan: a licence for a rented car, diving things for dives", () => {
    const city = tripWith([[{ id: "a", type: "place", title: "Museum" }]]);
    expect(packingSuggestions(city)).toEqual(["id", "insurance", "cards", "clothes", "shoes", "toiletries", "medicines", "chargers", "powerBank"]);
    const dive = tripWith([
      [
        { id: "f", type: "transport", title: "Flight", transport: { kind: "flight" } },
        { id: "c", type: "rental", title: "Car", rental: { vehicle: "car", days: 2 } },
        { id: "d", type: "dive", title: "Reef", dive: { dives: 2, gas: "air" } },
      ],
    ]);
    expect(packingSuggestions(dive)).toEqual(expect.arrayContaining(["licence", "adapter", "divingCard", "seasickness", "swimwear"]));
  });

  it("dresses for the usual weather, and leaves out what is on the list", () => {
    const trip = tripWith([[]]);
    expect(packingSuggestions(trip, [month({ highC: 33, rainDays: 14 })])).toEqual(expect.arrayContaining(["sunHat", "repellent", "rainJacket"]));
    expect(packingSuggestions(trip, [month({ lowC: 1 })])).toContain("warmJacket");
    expect(packingSuggestions(listed(trip, { x: suggestedItem("id", "x") }))).not.toContain("id");
  });
});

describe("the packing list", () => {
  const trip = listed(tripWith([[], [], []]), {
    a: { id: "a", label: "Drone", group: "tech", done: true },
    b: { id: "b", key: "clothes", group: "clothes" },
  });

  it("is grouped, counted and named in the app's language", () => {
    expect(packingByGroup(trip).map((g) => [g.group, g.items.length])).toEqual([["clothes", 1], ["tech", 1]]);
    expect(packingProgress(trip)).toEqual({ done: 1, total: 2 });
    expect(packLabel(trip.packing!.a, trip, "pl")).toBe("Drone");
    expect(packLabel(trip.packing!.b, trip, "en")).toBe("Clothes for 3 days");
  });

  it("keeps what was ticked on the phone and added on the PC", () => {
    const phone = listed(trip, { ...trip.packing, b: { ...trip.packing!.b, done: true } });
    const pc = listed(trip, { ...trip.packing, c: { id: "c", label: "Book", group: "other" } });
    const merged = mergeTrips(trip, phone, pc).packing!;
    expect(merged.b.done).toBe(true);
    expect(Object.keys(merged)).toEqual(["a", "b", "c"]);
  });
});

describe("the plug adapter", () => {
  const flightTo = (address: string) =>
    tripWith([[{ id: "f", type: "transport", title: "Flight", transport: { kind: "flight", toLocation: { lat: 0, lng: 0, address } } }]]);
  it.each([
    ["Lisboa, Portugalia", ["PL"], false],
    ["Lisbon, Portugal", ["PL"], false],
    ["Valletta, Malta", ["PL"], true],
    ["Lisbon, Portugal", ["GB"], true],
    ["Lisbon, Portugal", undefined, true],
  ])("%s with passports %j: %s", (address, passports, wanted) => {
    expect(packingSuggestions({ ...flightTo(address), passports }).includes("adapter")).toBe(wanted);
  });
});
