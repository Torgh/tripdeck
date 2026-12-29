import { describe, expect, it } from "vitest";
import { actualEnd, profilePath, sortedLog, thinProfile } from "./diveLog";
import { flightSoon, flyFrom, computeDiveWarnings } from "./diveSafety";
import { tripWith } from "./testUtils";
import { computeTripTimeline } from "./timeline";
import type { DiveDetails, Item } from "./types";

describe("dive log", () => {
  it("thins a profile but keeps its ends and the deepest point", () => {
    const long = Array.from({ length: 1000 }, (_, i): [number, number] => [i / 20, i === 333 ? 41.27 : 10]);
    const thin = thinProfile(long);
    expect(thin.length).toBeLessThanOrEqual(40);
    expect(thin[0][0]).toBe(0);
    expect(thin.at(-1)![0]).toBe(50);
    expect(Math.max(...thin.map(([, m]) => m))).toBe(41.3);
    expect(thinProfile([[0, 0], [1.26, 5.04]])).toEqual([[0, 0], [1.3, 5]]);
  });

  it("knows when the diving ended: typed in, else from the last dive", () => {
    const log = [{ start: "11:00", maxDepthM: 18, durationMin: 50 }, { start: "09:00", maxDepthM: 28, durationMin: 45 }];
    expect(actualEnd({ log })).toBe(11 * 60 + 50);
    expect(actualEnd({ log, endedAt: "12:05" })).toBe(12 * 60 + 5);
    expect(actualEnd({ log: [{ maxDepthM: 18, durationMin: 50 }] })).toBeUndefined();
    expect(sortedLog(log).map((d) => d.start)).toEqual(["09:00", "11:00"]);
  });

  it("draws the surface at the top", () => {
    expect(profilePath([[0, 0], [5, 20], [10, 0]], 100, 20)).toBe("M0.0 0.0L50.0 20.0L100.0 0.0");
  });
});

describe("when one can fly", () => {
  const dive = (more: Partial<DiveDetails> = {}): Item => ({ id: "d", type: "dive", title: "Reef", startTime: "09:00", durationMin: 240, dive: { dives: 2, gas: "air", ...more } });
  const flight: Item = { id: "f", type: "transport", title: "Home", startTime: "08:00", transport: { kind: "flight" } };
  const at = (more?: Partial<DiveDetails>, items: Item[][] = [[dive(more)], [flight]]) => {
    const trip = tripWith(items);
    const timelines = computeTripTimeline(trip);
    return { trip, timelines, from: flyFrom(trip, timelines, "d") };
  };

  it("counts from the plan, then from the real end", () => {
    expect(at().from).toEqual({ dayIndex: 1, min: 7 * 60, hours: 18, actual: false });
    expect(at({ endedAt: "15:30" }).from).toEqual({ dayIndex: 1, min: 9 * 60 + 30, hours: 18, actual: true });
    // One dive made of the two planned.
    expect(at({ log: [{ start: "09:10", maxDepthM: 20, durationMin: 50 }] }).from).toEqual({ dayIndex: 0, min: 22 * 60, hours: 12, actual: true });
  });

  it("warns about the flight by the real end", () => {
    const planned = at();
    expect(computeDiveWarnings(planned.trip, planned.timelines).get("f")).toBeUndefined();
    const late = at({ endedAt: "15:30" });
    expect(computeDiveWarnings(late.trip, late.timelines).get("f")?.[0].message).toMatch(/18 h/);
  });

  it("knows whether a flight follows soon", () => {
    const { trip, timelines } = at();
    expect(flightSoon(trip, timelines, "d")).toBe(true);
    const later = at(undefined, [[dive()], [], [], [flight]]);
    expect(flightSoon(later.trip, later.timelines, "d")).toBe(false);
    const before = at(undefined, [[flight, dive()]]);
    expect(flightSoon(before.trip, before.timelines, "d")).toBe(false);
  });
});
