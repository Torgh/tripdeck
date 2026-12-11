import { describe, expect, it } from "vitest";
import { dayWarnings, daySummary } from "./dayRail";
import type { DayTimeline, Issue } from "./timeline";
import type { Item, Trip } from "./types";

const items: Record<string, Item> = {
  h: { id: "h", type: "stay", title: "Hotel", stay: { nights: 2 } },
  a: { id: "a", type: "place", title: "Valletta old town" },
  b: { id: "b", type: "place", title: "St John's Co-Cathedral" },
  c: { id: "c", type: "activity", title: "Noon gun" },
};

function trip(): Trip {
  return {
    id: "x",
    name: "Malta",
    destination: "Malta",
    startDate: "2027-10-24",
    interests: "",
    defaultMode: "DRIVE",
    days: [
      { id: "d1", itemIds: ["h", "a", "b", "c"], startTime: "09:00" },
      { id: "d2", itemIds: [], startTime: "09:00", label: "Rest day" },
    ],
    ideas: [],
    items,
    legs: {},
    updatedAt: "2026-12-11T00:00:00.000Z",
  };
}

const timeline = (entries: { itemId: string; issues: Issue[] }[], travelMin = 0) =>
  ({ dayId: "d1", dayIndex: 0, entries, travelMin, endMin: 0 }) as unknown as DayTimeline;

describe("daySummary", () => {
  it("names the first places, the cards and the time on the road", () => {
    expect(daySummary(trip(), 0, timeline([], 69), "en")).toBe("Valletta old town · St John's Co-Cathedral · 4 cards · 1h 9m");
  });

  it("uses the day's label and says when it has no cards", () => {
    const t = trip();
    expect(daySummary(t, 1, undefined, "en")).toBe("No cards yet");
    t.days[1].itemIds = ["c"];
    expect(daySummary(t, 1, undefined, "en")).toBe("Rest day · 1 card");
  });
});

describe("dayWarnings", () => {
  it("collects the warnings of the timeline and the extra ones, without info notes", () => {
    const tl = timeline([
      { itemId: "b", issues: [{ level: "warn", message: "Closed on Sundays" }] },
      { itemId: "c", issues: [{ level: "info", message: "Fixed time" }] },
    ]);
    const extra = new Map<string, Issue[]>([["c", [{ level: "warn", message: "Arrives 67 min late" }]]]);
    expect(dayWarnings(trip(), [tl], extra).map((w) => [w.item.id, w.dayIndex, w.message])).toEqual([
      ["b", 0, "Closed on Sundays"],
      ["c", 0, "Arrives 67 min late"],
    ]);
  });
});
