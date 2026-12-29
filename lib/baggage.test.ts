import { describe, expect, it } from "vitest";
import { baggageChecks, bagLoads, isWeighed, parseKg, unassigned } from "./baggage";
import { tripWith } from "./testUtils";
import type { Item, PackItem, Trip } from "./types";

const flight = (id: string, bagKg?: number, cabinKg?: number): Item => ({ id, type: "transport", title: id, transport: { kind: "flight", bagKg, cabinKg } });
const things = (...items: Partial<PackItem>[]) => Object.fromEntries(items.map((p, i) => [`p${i}`, { id: `p${i}`, group: "other" as const, ...p }]));
const people = { a: { id: "a", name: "Ala" }, t: { id: "t", name: "Tomek" } };
const trip = (more: Partial<Trip>, cards = [flight("QR", 25, 7), flight("FD", 20)]): Trip => ({ ...tripWith([cards]), ...more });

describe("baggage", () => {
  it("holds the bags against every limit on the way", () => {
    const t = trip({ packing: things({ weightG: 15000 }, { weightG: 6500 }, { weightG: 5000, cabin: true }, {}) });
    expect(bagLoads(t)).toEqual([
      { bag: "hold", who: undefined, g: 21500, unweighed: 1 },
      { bag: "cabin", who: undefined, g: 5000, unweighed: 0 },
    ]);
    expect(baggageChecks(t).map((c) => [c.item.id, c.bag, c.overG])).toEqual([["QR", "hold", 0], ["QR", "cabin", 0], ["FD", "hold", 1500]]);
  });

  it("counts everybody's limits together until things have an owner", () => {
    const packing = things({ weightG: 15000 }, { weightG: 23000 });
    expect(baggageChecks(trip({ packing, travellers: people })).map((c) => [c.item.id, c.limitG, c.overG])).toEqual([["QR", 50000, 0], ["FD", 40000, 0]]);
    const owned = trip({ packing: things({ weightG: 15000, who: "a" }, { weightG: 23000, who: "t" }, { weightG: 900 }), travellers: people });
    expect(baggageChecks(owned).filter((c) => c.overG).map((c) => [c.item.id, c.who, c.overG])).toEqual([["FD", "t", 3000]]);
    expect(unassigned(owned)).toHaveLength(1);
    // Only Ala flies on.
    const alone = trip({ packing: owned.packing, travellers: people }, [{ ...flight("FD", 20), who: ["a"] }]);
    expect(baggageChecks(alone).map((c) => [c.who, c.overG])).toEqual([["a", 0]]);
  });

  it("says nothing before anything has a weight", () => {
    const t = trip({ packing: things({}) });
    expect(isWeighed(t)).toBe(false);
    expect(baggageChecks(t)).toEqual([]);
  });

  it("reads kilos written either way", () => {
    expect([parseKg("1,25"), parseKg(" 0.9 "), parseKg(""), parseKg("abc"), parseKg("-1"), parseKg("900")]).toEqual([1250, 900, undefined, undefined, undefined, undefined]);
  });
});
