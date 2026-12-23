import { describe, expect, it } from "vitest";
import { tripWith } from "./testUtils";
import { widgetStops } from "./widget";

const trip = {
  ...tripWith([
    [{ id: "a", type: "place", title: "Mdina", startTime: "09:00", durationMin: 60, location: { lat: 35.88, lng: 14.4, address: "Mdina, Malta" }, booking: { reference: "SECRET" } }],
    [
      {
        id: "b",
        type: "dive",
        title: "Reef",
        startTime: "08:30",
        location: { lat: 35.98, lng: 14.33 },
        meeting: { time: "07:30", place: "Dive centre", location: { lat: 35.95, lng: 14.42 } },
      },
    ],
  ]),
  startDate: "2026-12-24",
};

describe("widgetStops", () => {
  it("lists what is still to come, by when to turn up and where", () => {
    const stops = widgetStops([trip], "en", new Date(2026, 11, 24, 8, 0));
    expect(stops.map((s) => [s.day, s.title.replace(/^\P{L}+/u, "")])).toEqual([[0, "Mdina"], [1, "Reef"]]);
    expect(stops[0]).toMatchObject({ until: new Date(2026, 11, 24, 9, 30).getTime(), detail: "Mdina, Malta" });
    expect(stops[0].when).toMatch(/24 Dec · 09:00$/);
    expect(stops[1].when).toMatch(/07:30$/);
    expect(stops[1].detail).toContain("Dive centre");
    expect(stops[1].navigate).toContain("35.95");
    expect(JSON.stringify(stops)).not.toContain("SECRET");
  });

  it("moves on half an hour after a stop's time, and skips plans without dates", () => {
    expect(widgetStops([trip], "en", new Date(2026, 11, 24, 9, 31))).toHaveLength(1);
    expect(widgetStops([trip], "en", new Date(2026, 11, 26))).toEqual([]);
    expect(widgetStops([{ ...trip, startDate: undefined }], "en", new Date(2026, 11, 24))).toEqual([]);
  });
});
