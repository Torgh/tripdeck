import { describe, expect, it } from "vitest";
import {
  defaultDayIndex,
  groupTrips,
  hasEnded,
  localIsoDate,
  navigationUrl,
  nextTripId,
  placeUrl,
  sortTrips,
  todayIndex,
  tripCountdown,
  shortTripDates,
  tripDates,
  tripDayLabel,
  tripDayTitle,
  tripStatus,
} from "./itinerary";
import { tripWith } from "./testUtils";

// Starts Mon 1 Jun 2026, three days.
const trip = tripWith([[], [], []]);
/** Local noon on 2026-06-<day>, so the result does not depend on the machine's time zone. */
const june = (day: number) => new Date(2026, 5, day, 12);

describe("localIsoDate", () => {
  it("uses the device's calendar day, not UTC", () => {
    expect(localIsoDate(new Date(2026, 0, 9, 23, 59))).toBe("2026-01-09");
    expect(localIsoDate(new Date(2026, 11, 31, 0, 1))).toBe("2026-12-31");
  });
});

describe("todayIndex / defaultDayIndex", () => {
  it.each([
    [31, undefined, 0],
    [1, 0, 0],
    [3, 2, 2],
    [4, undefined, 2],
  ])("on day %i of June: today %s, opens on %i", (day, today, open) => {
    const now = day === 31 ? new Date(2026, 4, 31, 12) : june(day);
    expect(todayIndex(trip, now)).toBe(today);
    expect(defaultDayIndex(trip, now)).toBe(open);
  });
});

describe("tripStatus", () => {
  it.each([
    [new Date(2026, 4, 20, 12), "Starts in 12 days"],
    [new Date(2026, 4, 31, 12), "Starts tomorrow"],
    [june(2), "Day 2 of 3"],
    [june(10), "Ended"],
  ])("%s → %s", (now, status) => {
    expect(tripStatus(trip, now)).toBe(status);
  });
});

describe("tripCountdown", () => {
  it.each([
    [new Date(2026, 4, 20, 12), { phase: "upcoming", value: "12", label: "days" }],
    [new Date(2026, 4, 31, 12), { phase: "upcoming", value: "1", label: "day" }],
    [june(2), { phase: "ongoing", value: "2/3", label: "today" }],
    [june(10), { phase: "ended", value: "✓", label: "ended" }],
  ])("%s", (now, countdown) => {
    expect(tripCountdown(trip, now)).toEqual(countdown);
  });
});

describe("sortTrips", () => {
  const starting = (id: string, startDate: string) => ({ ...trip, id, startDate });

  it("puts the trip under way and the soonest first, and ended trips last, the latest first", () => {
    const trips = [
      starting("old", "2025-03-01"),
      starting("later", "2026-08-01"),
      starting("recent", "2026-05-01"),
      starting("now", "2026-06-09"),
      starting("soon", "2026-06-20"),
    ];
    expect(sortTrips(trips, june(10)).map((t) => t.id)).toEqual(["now", "soon", "later", "recent", "old"]);
  });
});

describe("groupTrips / hasEnded", () => {
  const now = new Date(2027, 9, 24, 12);
  const starting = (id: string, startDate?: string) => ({ ...tripWith([[], []]), id, startDate });
  const trips = [starting("past", "2027-10-22"), starting("last day", "2027-10-23"), starting("next", "2027-10-25"), starting("open")];

  it("puts trips under way, coming up and ended in their own sections", () => {
    const groups = groupTrips(trips, now);
    const ids = (list: { id: string }[]) => list.map((t) => t.id);
    expect(ids(groups.current)).toEqual(["last day"]);
    expect(ids(groups.coming)).toEqual(["next", "open"]);
    expect(ids(groups.earlier)).toEqual(["past"]);
  });

  it("ends a trip the day after its last one; open dates never end", () => {
    expect(trips.map((t) => hasEnded(t, now))).toEqual([true, false, false, false]);
  });
});

describe("nextTripId", () => {
  const starting = (id: string, startDate: string) => ({ ...trip, id, startDate });

  it("picks the soonest trip still to come", () => {
    const trips = [starting("later", "2026-08-01"), starting("soon", "2026-06-20"), starting("past", "2026-01-01")];
    expect(nextTripId(trips, june(10))).toBe("soon");
  });

  it("prefers the trip under way", () => {
    const trips = [starting("soon", "2026-06-11"), starting("now", "2026-06-09")];
    expect(nextTripId(trips, june(10))).toBe("now");
  });

  it("is undefined when every trip has ended", () => {
    expect(nextTripId([starting("past", "2026-01-01")], june(10))).toBeUndefined();
  });
});

describe("navigationUrl", () => {
  it("routes to the coordinates and the Google place, in the leg's mode", () => {
    const url = new URL(navigationUrl({ location: { lat: 19.36, lng: 98.44, placeId: "ChIJ" } }, "TWO_WHEELER")!);
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps/dir/");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      api: "1",
      destination: "19.36,98.44",
      destination_place_id: "ChIJ",
      travelmode: "two-wheeler",
    });
  });

  it("falls back to the address and leaves the mode to Maps for ferries and flights", () => {
    const url = new URL(navigationUrl({ location: { lat: NaN, lng: NaN, address: "Pai, Thailand" } }, "FERRY")!);
    expect(url.searchParams.get("destination")).toBe("Pai, Thailand");
    expect(url.searchParams.has("travelmode")).toBe(false);
  });

  it("needs somewhere to go", () => {
    expect(navigationUrl({})).toBeUndefined();
    expect(navigationUrl({ location: { lat: NaN, lng: NaN } })).toBeUndefined();
  });
});

describe("placeUrl", () => {
  it("shows the coordinates and the Google place", () => {
    const url = new URL(placeUrl({ location: { lat: 19.36, lng: 98.44, placeId: "ChIJ" } })!);
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps/search/");
    expect(Object.fromEntries(url.searchParams)).toEqual({ api: "1", query: "19.36,98.44", query_place_id: "ChIJ" });
  });

  it("falls back to the address", () => {
    const url = new URL(placeUrl({ location: { lat: NaN, lng: NaN, address: "Pai, Thailand" } })!);
    expect(url.searchParams.get("query")).toBe("Pai, Thailand");
    expect(url.searchParams.has("query_place_id")).toBe(false);
  });

  it("needs somewhere to show", () => {
    expect(placeUrl({})).toBeUndefined();
    expect(placeUrl({ location: { lat: NaN, lng: NaN } })).toBeUndefined();
  });
});

describe("early plans with open dates", () => {
  const open = { ...tripWith([[], []]), startDate: undefined, timing: "spring 2027" };

  it("has no today, opens on the first day and counts down to nothing", () => {
    expect(todayIndex(open, june(1))).toBeUndefined();
    expect(defaultDayIndex(open, june(1))).toBe(0);
    expect(tripStatus(open, june(1))).toBe("Dates open");
    expect(tripCountdown(open, june(1))).toEqual({ phase: "open", value: "?", label: "no dates" });
    expect(tripCountdown(open, june(1), "pl").label).toBe("bez terminu");
  });

  it("shows the rough timing instead of dates, and day numbers alone", () => {
    expect(tripDates(open)).toBe("spring 2027");
    expect(tripDates({ ...open, timing: undefined })).toBe("Dates open");
    expect(tripDates(trip)).toBe("Mon 1 Jun – Wed 3 Jun");
    expect(shortTripDates(open)).toBe("spring 2027");
    expect(shortTripDates(trip)).toBe("1–3 Jun");
    expect(shortTripDates(trip, "pl")).toBe("1–3 cze");
    expect(shortTripDates({ ...trip, startDate: "2027-05-31" })).toMatch(/^31 May\s–\s2 Jun$/);
    expect(tripDayTitle(open, 1)).toBe("Day 2");
    expect(tripDayTitle(trip, 1)).toBe("Day 2 · Tue 2 Jun");
    expect(tripDayLabel(open, 0)).toBeUndefined();
  });

  it("lists early plans after the coming trips and before the ended ones, never as next", () => {
    const ended = { ...tripWith([[]]), id: "ended", startDate: "2026-01-01" };
    const soon = { ...tripWith([[]]), id: "soon", startDate: "2026-07-01" };
    const idea = { ...open, id: "idea", updatedAt: "2026-05-01T00:00:00Z" };
    const newer = { ...open, id: "newer", updatedAt: "2026-05-20T00:00:00Z" };
    expect(sortTrips([ended, idea, soon, newer], june(1)).map((t) => t.id)).toEqual(["soon", "newer", "idea", "ended"]);
    expect(nextTripId([idea, ended], june(1))).toBeUndefined();
    expect(nextTripId([idea, soon], june(1))).toBe("soon");
  });
});
