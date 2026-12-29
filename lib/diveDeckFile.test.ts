import { describe, expect, it } from "vitest";
import { applyDiveDeck } from "./diveDeck";
import { divePlanFile, isDiveDeckFile, readDiveDeckFile } from "./diveDeckFile";
import { tripWith } from "./testUtils";
import type { Item } from "./types";

const dive: Item = { id: "d", type: "dive", title: "Reef", dive: { dives: 1, gas: "air", maxDepthM: 18 } };
const file = (trip: object = {}, more: object = {}) => ({
  format: "divedeck/trip",
  version: 1,
  id: "t",
  name: "Malta",
  trip: { own: false, dives: [{ itemId: "d", date: "2026-06-01", logged: [{ id: "x", start: "2026-06-01T09:12:00", maxDepthM: 17.6, durationMin: 41.4, deco: false, life: ["Turtle"] }] }], ...trip },
  profiles: { x: Array.from({ length: 200 }, (_, i) => [i / 5, i === 90 ? 17.6 : 10]) },
  ...more,
});

describe("DiveDeck's phone app and this one", () => {
  it("shares the dives as a file, and none for a trip without dives", () => {
    const trip = tripWith([[dive]]);
    expect(divePlanFile(trip)).toMatchObject({ format: "tripdeck/dive-plan", version: 1, id: trip.id, plan: { dives: [{ itemId: "d", maxDepthM: 18 }] } });
    expect(divePlanFile(tripWith([[]]))).toBeUndefined();
  });

  it("reads the dives as they went, with a small profile", async () => {
    expect(isDiveDeckFile(file())).toBe(true);
    const theirs = await readDiveDeckFile(file());
    expect(theirs).toMatchObject({ id: "t", name: "Malta" });
    const [entry] = applyDiveDeck(tripWith([[dive]]), theirs!.trip).trip.items.d.dive!.log!;
    expect(entry).toMatchObject({ id: "x", start: "09:12", maxDepthM: 17.6, durationMin: 41, life: ["Turtle"] });
    expect(entry.profile!.length).toBeLessThanOrEqual(40);
    expect(entry.profile!.some(([, m]) => m === 17.6)).toBe(true);
  });

  it("turns down a damaged file, a newer one and a trip made in DiveDeck", async () => {
    expect(isDiveDeckFile({ format: "divedeck/export" })).toBe(false);
    expect(isDiveDeckFile(null)).toBe(false);
    expect(await readDiveDeckFile(file({ dives: "none" }))).toBeUndefined();
    expect(await readDiveDeckFile(file({}, { version: 2 }))).toBeUndefined();
    expect(await readDiveDeckFile(file({ own: true }))).toBeUndefined();
  });
});
