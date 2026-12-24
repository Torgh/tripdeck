import { describe, expect, it } from "vitest";
import { prepareDay, type DayInput } from "./optimizeDay";

const stop = (id: string, lng: number, extra = {}) => ({ id, lat: 35.9, lng, durationMin: 60, ...extra });
const input: DayInput = {
  date: "2027-05-03",
  dayStartTime: "09:00",
  mode: "DRIVE",
  base: { id: "hotel", lat: 35.9, lng: 14.0 },
  items: [stop("far", 14.3), stop("near", 14.1), stop("middle", 14.2)],
};
/** Minutes by distance along the line the stops are on. */
const route = async (points: { lng: number }[]) => points.map((a) => points.map((b) => Math.round(Math.abs(a.lng - b.lng) * 100)));

describe("prepareDay", () => {
  it("finds the order with the least travel and answers with card ids", async () => {
    const { baselineIdx, answer } = await prepareDay(input, route);
    const result = answer(baselineIdx, "fastest", ["tip"]);
    expect(result.order).toEqual(["near", "middle", "far"]);
    expect(result.baselineOrder).toEqual(result.order);
    expect(result).toMatchObject({ reasoning: "fastest", tips: ["tip"], estimated: false });
    expect(result.metrics.proposed).toEqual(result.metrics.baseline);
    expect(result.metrics.proposed.travelMin).toBeLessThan(result.metrics.current.travelMin);
  });

  it("keeps a fixed time, also for a day without a date or a base", async () => {
    const { baselineIdx, toIds, optInput } = await prepareDay(
      { ...input, date: undefined, base: undefined, items: [stop("a", 14.1), stop("show", 14.2, { fixedStart: "09:00" })] },
      route,
    );
    expect(toIds(baselineIdx)).toEqual(["show", "a"]);
    expect(optInput).toMatchObject({ hasStart: false, weekday: undefined });
  });

  it("keeps the night's stay last, on short and long days", async () => {
    const stay = stop("stay", 14.05, { last: true });
    for (const extra of [0, 8]) {
      const items = [...input.items, ...Array.from({ length: extra }, (_, i) => stop(`s${i}`, 14.31 + i / 100)), stay];
      const { baselineIdx, toIds } = await prepareDay({ ...input, items }, route);
      expect(toIds(baselineIdx).at(-1)).toBe("stay");
      expect(new Set(baselineIdx).size).toBe(items.length);
    }
  });

  it("falls back to estimates when no route service answers", async () => {
    const { estimated } = await prepareDay(input, () => Promise.reject(new Error("offline")));
    expect(estimated).toBe(true);
  });
});
