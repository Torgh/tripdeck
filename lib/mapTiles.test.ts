import { describe, expect, it } from "vitest";
import { coversTrip, MAX_TILES, tripPoints, tripTiles } from "./mapTiles";
import { tripWith } from "./testUtils";
import type { Item } from "./types";

const at = (id: string, lat: number, lng: number): Item => ({ id, type: "place", title: id, location: { lat, lng } });

describe("tripTiles", () => {
  it("starts with the whole world and ends with the streets at a stop", () => {
    const tiles = tripTiles(tripWith([[at("Cagliari", 39.2238, 9.1217)]]));
    expect(tiles[0]).toBe("0/0/0");
    expect(tiles).toContain("14/8607/6248");
    expect(new Set(tiles).size).toBe(tiles.length);
    expect(tiles.length).toBeLessThan(150);
  });

  it("stays within the limit for a long trip and keeps every stop's own tile", () => {
    const stops = Array.from({ length: 60 }, (_, i) => at(`s${i}`, 36 + i * 0.3, -5 + i * 0.5));
    const tiles = tripTiles(tripWith([stops]));
    expect(tiles.length).toBeLessThanOrEqual(MAX_TILES);
    expect(tiles.filter((t) => t.startsWith("13/")).length).toBeGreaterThanOrEqual(60);
  });

  it("does not fill the ocean between two continents", () => {
    expect(tripTiles(tripWith([[at("Krakow", 50.06, 19.94), at("Cancun", 21.16, -86.85)]])).length).toBeLessThan(700);
  });

  it("is empty for a trip without places", () => {
    expect(tripTiles(tripWith([[{ id: "a", type: "note" as never, title: "A" }]]))).toEqual([]);
  });
});

describe("coversTrip", () => {
  it("notices a place added somewhere else", () => {
    const trip = tripWith([[at("a", 39.2, 9.1)]]);
    const kept = tripPoints(trip);
    expect(coversTrip(kept, trip)).toBe(true);
    trip.items.b = at("b", 40.9, 9.5);
    expect(coversTrip(kept, trip)).toBe(false);
  });
});
