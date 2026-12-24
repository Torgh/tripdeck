import { describe, expect, it } from "vitest";
import { demoTrip } from "./demo";
import { COVER_SKIES, tripCover } from "./tripCover";
import { createTrip } from "./tripOps";

describe("tripCover", () => {
  it("draws the route inside the tile", () => {
    const { route } = tripCover(demoTrip());
    expect(route.length).toBeGreaterThan(3);
    for (const [x, y] of route) {
      expect(x).toBeGreaterThanOrEqual(10);
      expect(x).toBeLessThanOrEqual(38);
      expect(y).toBeGreaterThanOrEqual(10);
      expect(y).toBeLessThanOrEqual(38);
    }
  });

  it("has no route for a trip without places, or with all of them in one spot", () => {
    const empty = createTrip({ name: "A", destination: "B", startDate: "2027-01-01", days: 2 });
    expect(tripCover(empty).route).toEqual([]);
    const demo = demoTrip();
    for (const item of Object.values(demo.items)) if (item.location) item.location = { lat: 36, lng: 14 };
    expect(tripCover(demo).route).toEqual([]);
  });

  it("keeps a trip's colours, and gives different trips different ones", () => {
    const trip = demoTrip();
    expect(tripCover({ ...trip, name: "Renamed" }).sky).toEqual(tripCover(trip).sky);
    const skies = new Set(Array.from({ length: 40 }, (_, i) => tripCover({ ...trip, id: `trip-${i}` }).sky));
    expect(skies.size).toBe(COVER_SKIES.length);
  });
});
