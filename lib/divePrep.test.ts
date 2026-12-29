import { describe, expect, it } from "vitest";
import { prepBasis, prepChanges } from "./divePrep";
import { tripWith } from "./testUtils";
import type { Item } from "./types";

const dive: Item = { id: "d", type: "dive", title: "Reef", startTime: "09:00", dive: { dives: 2, gas: "nitrox", mix: "EAN32", maxDepthM: 28, site: "Sail Rock" } };
const flight: Item = { id: "f", type: "transport", title: "Home", startTime: "14:00", transport: { kind: "flight" } };

const prepared = () => {
  const trip = tripWith([[dive], [], [flight]]);
  const basis = prepBasis(trip, dive);
  const item: Item = { ...dive, dive: { ...dive.dive!, prep: { status: "ready", summary: "ok", updatedAt: "2026-05-01", basis } } };
  return { trip: { ...trip, items: { ...trip.items, d: item } }, item, basis };
};

describe("dive preparation against the plan", () => {
  it("keeps what the card said, with the next flight", () => {
    expect(prepared().basis).toEqual({ full: true, date: "2026-06-01", startTime: "09:00", site: "Sail Rock", maxDepthM: 28, gas: "EAN32", dives: 2, flight: "2026-06-03 14:00" });
  });

  it("fits until something it was worked out from changes", () => {
    const { trip, item } = prepared();
    expect(prepChanges(trip, item)).toEqual([]);
    // Written another way, not changed.
    const same = { ...item, startTime: "9:00", dive: { ...item.dive!, site: "sail rock " } };
    expect(prepChanges({ ...trip, items: { ...trip.items, d: same } }, same)).toEqual([]);
    const deeper = { ...item, dive: { ...item.dive!, maxDepthM: 38, mix: undefined } };
    expect(prepChanges({ ...trip, items: { ...trip.items, d: deeper } }, deeper)).toEqual(["maxDepthM", "gas"]);
    const earlier = { ...trip, items: { ...trip.items, f: { ...flight, startTime: "06:00" } } };
    expect(prepChanges(earlier, item)).toEqual(["flight"]);
  });

  it("says nothing about a preparation that never said what it was based on", () => {
    const { trip, item, basis } = prepared();
    const old = { ...item, dive: { ...item.dive!, maxDepthM: 40, prep: { ...item.dive!.prep!, basis: undefined } } };
    expect(prepChanges(trip, old)).toEqual([]);
    // From DiveDeck: what it did not know is no change.
    const partly = { ...item, dive: { ...item.dive!, prep: { ...item.dive!.prep!, basis: { date: basis.date } } } };
    expect(prepChanges(trip, partly)).toEqual([]);
  });
});
