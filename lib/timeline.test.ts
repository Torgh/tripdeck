import { describe, expect, it } from "vitest";
import { routeKey } from "./geo";
import { tripWith } from "./testUtils";
import { beThereBy, computeDayTimeline, endText, findBase, fixedDayStart, hoursOn, isOpenDuring, leaveByText, legDistance } from "./timeline";
import { type Trip, legKey, type Item } from "./types";

describe("hoursOn", () => {
  const at = (day: number, hour: number, minute = 0) => ({ day, hour, minute });

  it("lists the day's hours in order, also past midnight", () => {
    const periods = [
      { open: at(1, 18), close: at(2, 1, 30) },
      { open: at(1, 9), close: at(1, 14, 5) },
    ];
    expect(hoursOn(periods, 1)).toEqual(["09:00–14:05", "18:00–01:30"]);
    expect(hoursOn(periods, 2)).toEqual([]);
  });

  it("tells open all day from unknown", () => {
    expect(hoursOn([{ open: at(0, 0) }], 3)).toBe("24h");
    expect(hoursOn(undefined, 3)).toBeUndefined();
    expect(hoursOn([], 3)).toBeUndefined();
  });
});

describe("isOpenDuring", () => {
  const nineToFive = [1, 2, 3, 4, 5].map((day) => ({
    open: { day, hour: 9, minute: 0 },
    close: { day, hour: 17, minute: 0 },
  }));
  it("handles regular hours", () => {
    expect(isOpenDuring(nineToFive, 1, 600, 660)).toBe(true);
    expect(isOpenDuring(nineToFive, 1, 960, 1080)).toBe(false);
    expect(isOpenDuring(nineToFive, 0, 600, 660)).toBe(false);
  });
  it("handles past-midnight closing and 24/7", () => {
    const bar = [{ open: { day: 5, hour: 20, minute: 0 }, close: { day: 6, hour: 2, minute: 0 } }];
    expect(isOpenDuring(bar, 5, 22 * 60, 23 * 60 + 30)).toBe(true);
    expect(isOpenDuring([{ open: { day: 0, hour: 0, minute: 0 } }], 3, 0, 100)).toBe(true);
    expect(isOpenDuring(undefined, 3, 0, 100)).toBeUndefined();
  });
});

describe("computeDayTimeline", () => {
  it("flows items, waits for fixed times and flags lateness", () => {
    const a: Item = { id: "a", type: "place", title: "A", durationMin: 60 };
    const b: Item = { id: "b", type: "activity", title: "B", startTime: "11:00", durationMin: 60 };
    const c: Item = { id: "c", type: "activity", title: "C", startTime: "11:30", durationMin: 30 };
    const trip = tripWith([[a, b, c]]);
    trip.legs[legKey("a", "b")] = { mode: "FERRY", manualMin: 30 };
    trip.legs[legKey("b", "c")] = { mode: "BOAT", manualMin: 20 };
    const tl = computeDayTimeline(trip, 0);
    expect(tl.entries.map((e) => [e.start, e.end])).toEqual([
      [540, 600],
      [660, 720],
      [690, 720],
    ]);
    expect(tl.entries[1].issues).toHaveLength(0); // arrives 10:30, waits for 11:00
    expect(tl.entries[2].issues[0].message).toMatch(/50 min after/);
    expect(tl.travelMin).toBe(50);
  });

  it("lets the first appointment set the departure time", () => {
    const dive: Item = { id: "d", type: "dive", title: "Dive", startTime: "07:30", durationMin: 240 };
    const tl = computeDayTimeline(tripWith([[dive]]), 0); // day starts 09:00 by default
    expect(tl.entries[0].start).toBe(450);
    expect(tl.entries[0].issues).toHaveLength(0);
  });

  it("starts the day from the stay you slept in", () => {
    const hotel: Item = { id: "h", type: "stay", title: "Hotel", stay: { nights: 2 }, location: { lat: 0, lng: 0 } };
    const x: Item = { id: "x", type: "place", title: "X", location: { lat: 0, lng: 0.1 } };
    const trip = tripWith([[hotel], [x], [], []]);
    expect(findBase(trip, 1)?.id).toBe("h");
    expect(findBase(trip, 2)?.id).toBe("h");
    expect(findBase(trip, 3)).toBeUndefined();
    const tl = computeDayTimeline(trip, 1);
    expect(tl.entries[0].fromId).toBe("h");
    expect(tl.entries[0].legEstimated).toBe(true);
  });

  it("lets a few minutes' delay pass for a museum with nothing booked, not for a tour or a ticket", () => {
    const walk: Item = { id: "w", type: "place", title: "Walk", startTime: "13:00", durationMin: 60 };
    const lateBy = (next: Item, minutes: number) => {
      const trip = tripWith([[walk, next]]);
      trip.legs[legKey("w", next.id)] = { mode: "BOAT", manualMin: minutes };
      return computeDayTimeline(trip, 0).entries[1].issues.map((i) => i.message);
    };
    const museum: Item = { id: "m", type: "place", title: "Museum", startTime: "14:00", durationMin: 90 };
    expect(lateBy(museum, 8)).toEqual([]);
    expect(lateBy(museum, 20)).toEqual([expect.stringMatching(/20 min after the fixed start 14:00/)]);
    // A timed ticket, or a tour that leaves without you: 5 minutes is already worth knowing.
    expect(lateBy({ ...museum, booking: { status: "confirmed" } }, 8)).toEqual([expect.stringMatching(/8 min after/)]);
    expect(lateBy({ ...museum, type: "activity" }, 8)).toEqual([expect.stringMatching(/8 min after/)]);
  });

  it("treats a stay's time as the earliest check-in, not an appointment", () => {
    const tour: Item = { id: "t", type: "activity", title: "Tour", startTime: "13:00", durationMin: 60 };
    const late: Item = { id: "s", type: "stay", title: "Resort", startTime: "14:00", stay: { nights: 1 } };
    const trip = tripWith([[tour, late]]);
    trip.legs[legKey("t", "s")] = { mode: "BOAT", manualMin: 40 };
    const arrival = computeDayTimeline(trip, 0).entries[1];
    expect(arrival.start).toBe(14 * 60 + 40); // arrives 14:40, no waiting and no lateness warning
    expect(arrival.issues).toHaveLength(0);

    trip.items.s = { ...late, startTime: undefined, stay: { nights: 1, checkIn: "15:00" } };
    expect(computeDayTimeline(trip, 0).entries[1].issues).toEqual([
      { level: "info", message: "Arrives ~14:40, check-in from 15:00." },
    ]);
  });

  const at = (km: number) => ({ lat: 41.9 + km / 111.2, lng: 12.5 });
  const hotel = (over: Partial<Item> = {}): Item => ({ id: "h", type: "stay", title: "Hotel", location: at(0), stay: { nights: 1, checkOut: "11:00" }, ...over });

  it("leaves time to get out of the airport, except when changing planes", () => {
    const land: Item = { id: "f", type: "transport", title: "F", startTime: "10:00", durationMin: 60, location: at(900), transport: { kind: "flight", toLocation: at(0) } };
    const next: Item = { id: "n", type: "place", title: "N", location: at(0) };
    expect(computeDayTimeline(tripWith([[land, next]]), 0).entries[1]).toMatchObject({ exitMin: 45, start: 11 * 60 + 45 });
    land.transport!.exitMin = 20;
    expect(computeDayTimeline(tripWith([[land, next]]), 0).entries[1].start).toBe(11 * 60 + 20);
    const plane: Item = { ...next, type: "transport", transport: { kind: "flight" } };
    expect(computeDayTimeline(tripWith([[land, plane]]), 0).entries[1].exitMin).toBeUndefined();
  });

  it("reads a small-hours time after the evening as the night that follows", () => {
    const dinner: Item = { id: "d", type: "food", title: "D", startTime: "20:00", durationMin: 120 };
    const bar: Item = { id: "b", type: "food", title: "Bar", startTime: "01:00", durationMin: 60 };
    const [, late] = computeDayTimeline(tripWith([[dinner, bar], []]), 0).entries;
    expect(late).toMatchObject({ start: 1500, end: 1560, issues: [] });
    // First thing in the day it is the early morning.
    expect(computeDayTimeline(tripWith([[bar, dinner]]), 0).entries[0].start).toBe(60);
  });

  it("offers the next day for what comes after a landing past midnight", () => {
    const night: Item = { id: "f", type: "transport", title: "F", startTime: "22:00", durationMin: 240, transport: { kind: "flight" } };
    const walk: Item = { id: "w", type: "place", title: "Walk" };
    const trip = tripWith([[night, hotel(), walk], []]);
    const entry = computeDayTimeline(trip, 0).entries[2];
    expect(entry.issues[0]).toMatchObject({ level: "info", fix: { moveTo: { dayId: trip.days[1].id } } });
    expect(computeDayTimeline(trip, 0).entries[1].issues).toEqual([]);
    // One with a time is the next morning's, not ten hours late.
    walk.startTime = "10:00";
    const timed = computeDayTimeline(trip, 0).entries[2];
    expect(timed.start).toBe(1440 + 600);
    expect(timed.issues.map((i) => i.fix?.moveTo?.dayId)).toEqual([trip.days[1].id]);
  });

  it("has no way back after a night on the train", () => {
    const train = (durationMin: number): Item => ({ id: "t", type: "transport", title: "T", startTime: "22:00", durationMin, location: at(0), transport: { kind: "train", toLocation: at(300) } });
    const back = (durationMin: number) => computeDayTimeline(tripWith([[hotel({ stay: { nights: 2 } }), train(durationMin)], [], []]), 0).back;
    expect(back(9 * 60)).toBeUndefined();
    expect(back(60)).toBeDefined();
  });

  it("warns when a fixed time is outside the opening hours, unless there is a ticket for it", () => {
    const openingPeriods = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ open: { day, hour: 9, minute: 0 }, close: { day, hour: 19, minute: 0 } }));
    const castle: Item = { id: "c", type: "place", title: "Castle", startTime: "20:00", place: { openingPeriods } };
    const issues = (item: Item) => computeDayTimeline(tripWith([[item]]), 0).entries[0].issues.map((i) => i.message);
    expect(issues(castle)).toEqual(["May be closed at 20:00."]);
    expect(issues({ ...castle, startTime: "18:30" })).toEqual([]);
    expect(issues({ ...castle, startTime: "18:30", durationMin: 60 })).toEqual(["May be closed 18:30–19:30."]);
    expect(issues({ ...castle, booking: { status: "confirmed" } })).toEqual([]);
  });

  it("ends the day with the way back to the stay", () => {
    const sight: Item = { id: "s", type: "place", title: "S", location: at(10), durationMin: 60 };
    const trip = tripWith([[hotel({ stay: { nights: 2 } }), sight], [sight], []]);
    trip.defaultMode = "DRIVE";
    const day = computeDayTimeline(trip, 0);
    expect(day.back).toMatchObject({ itemId: "h", fromId: "s", start: day.endMin + day.back!.legMin! });
    expect(day.travelMin).toBeCloseTo(day.back!.legMin! * 2);
    // The last morning: no more nights there.
    expect(computeDayTimeline(tripWith([[hotel()], [sight]]), 1).back).toBeUndefined();
    // Ending at the stay itself, there is nowhere to go.
    expect(computeDayTimeline(tripWith([[sight, hotel()], []]), 0).back).toBeUndefined();
  });

  it("notes leaving for good after the check-out time", () => {
    const train: Item = { id: "t", type: "transport", title: "T", startTime: "12:00", location: at(2), transport: { kind: "train" } };
    const messages = (stay: Item) => computeDayTimeline(tripWith([[stay], [train], []]), 1).entries[0].issues.filter((i) => i.message.includes("Check-out"));
    expect(messages(hotel())).toHaveLength(1);
    expect(messages(hotel({ stay: { nights: 2, checkOut: "11:00" } }))).toEqual([]);
    expect(messages(hotel({ stay: { nights: 1, checkOut: "12:00" } }))).toEqual([]);
  });

  it("routes onwards from where a flight lands", () => {
    const flight: Item = {
      id: "f",
      type: "transport",
      title: "Flight",
      startTime: "13:25",
      durationMin: 75,
      location: { lat: 9.134, lng: 99.143 },
      transport: { kind: "flight", toLocation: { lat: 13.918, lng: 100.601 } },
    };
    const hotel: Item = { id: "h", type: "stay", title: "Hotel", location: { lat: 13.743, lng: 100.53 } };
    const trip = tripWith([[flight, hotel]]);
    const near = computeDayTimeline(trip, 0).entries[1];
    expect(near.start).toBeGreaterThan(14 * 60 + 40);
    expect(near.start).toBeLessThan(16 * 60 + 25); // ~20 km across Bangkok, not ~550 km from Surat Thani

    // A routed result counts only for the leg from the arrival point.
    trip.legs[legKey("f", "h")] = {
      mode: "TWO_WHEELER",
      result: { key: routeKey("TWO_WHEELER", flight.transport!.toLocation!, hotel.location!), durationSec: 2400, distanceM: 22000 },
    };
    expect(computeDayTimeline(trip, 0).entries[1]).toMatchObject({ start: 14 * 60 + 40 + 45 + 40, legEstimated: false });
  });

  it("records when each leg sets off, and plans the first appointment backwards", () => {
    const hotel: Item = { id: "h", type: "stay", title: "Hotel", stay: { nights: 1 }, location: { lat: 0, lng: 0 } };
    const tour: Item = { id: "t", type: "activity", title: "Tour", startTime: "08:00", durationMin: 120, location: { lat: 0, lng: 0.1 } };
    const lunch: Item = { id: "l", type: "food", title: "Lunch", durationMin: 60, location: { lat: 0, lng: 0.2 } };
    const tl = computeDayTimeline(tripWith([[hotel], [tour, lunch]]), 1);
    expect(tl.entries.map((e) => e.legAt)).toEqual([
      { min: 480, arriveBy: true },
      { min: 600, arriveBy: false },
    ]);
  });

  it("warns when a place is closed that weekday", () => {
    const museum: Item = {
      id: "m",
      type: "place",
      title: "Museum",
      place: { openingPeriods: [{ open: { day: 2, hour: 9, minute: 0 }, close: { day: 2, hour: 17, minute: 0 } }] },
    };
    const tl = computeDayTimeline(tripWith([[museum]]), 0); // 2026-06-01 is a Monday
    expect(tl.entries[0].issues[0].message).toMatch(/Closed/);
  });

  it("offers to move a closed place to the nearest day it opens", () => {
    const museum: Item = {
      id: "m",
      type: "place",
      title: "Museum",
      place: { openingPeriods: [{ open: { day: 2, hour: 9, minute: 0 }, close: { day: 2, hour: 17, minute: 0 } }] },
    };
    // Mon 1 – Thu 4 June: it opens only on Tuesday, day 2.
    const trip = tripWith([[], [], [museum], []]);
    expect(computeDayTimeline(trip, 2).entries[0].issues[0].fix).toEqual({
      label: "Move to Tue 2 Jun",
      moveTo: { dayId: trip.days[1].id },
    });
    // A trip without a Tuesday has nowhere to move it.
    const short = tripWith([[museum]]);
    expect(computeDayTimeline(short, 0).entries[0].issues[0].fix).toBeUndefined();
  });

  it("offers to start the day earlier when the delay builds up from the start", () => {
    const walk: Item = { id: "w", type: "place", title: "Walk", durationMin: 240 };
    const tour: Item = { id: "t", type: "activity", title: "Tour", startTime: "13:00", durationMin: 60 };
    const trip = tripWith([[walk, tour]]);
    trip.legs[legKey("w", "t")] = { mode: "BOAT", manualMin: 30 };
    // 09:00 + 4 h + 30 min = 13:30, half an hour late.
    expect(computeDayTimeline(trip, 0).entries[1].issues[0].fix).toEqual({
      label: "Start the day at 08:30",
      dayStart: { dayId: trip.days[0].id, time: "08:30" },
    });
    // After a fixed appointment, leaving the hotel earlier changes nothing.
    trip.items.w = { ...walk, startTime: "09:00" };
    expect(computeDayTimeline(trip, 0).entries[1].issues[0].fix).toBeUndefined();
  });
});

describe("meeting points", () => {
  const near = { lat: 35.9, lng: 14.5 };
  const far = { lat: 36.05, lng: 14.2 };
  const plan = (meeting: Item["meeting"], startTime?: string) =>
    tripWith([
      [
        { id: "a", type: "place", title: "Breakfast walk", startTime: "08:00", durationMin: 60, location: near },
        { id: "d", type: "dive", title: "Reef", startTime, location: far, meeting },
      ],
    ]);
  const dive = (trip: Trip) => computeDayTimeline(trip, 0).entries[1];

  it("travels to the meeting point, and is late against its time", () => {
    const own = dive(plan(undefined, "10:00"));
    const met = dive(plan({ time: "09:00", place: "Dive centre", location: near }, "10:00"));
    expect(met.legMin).toBeLessThan(own.legMin!);
    expect(met.issues).toEqual([]);
    expect(met.start).toBe(600);
    expect(dive(plan({ time: "08:30", location: near }, "10:00")).issues[0].message).toContain("08:30");
  });

  it("starts at the meeting time when nothing else is fixed, and ignores one after the start", () => {
    expect(dive(plan({ time: "09:30" }))).toMatchObject({ start: 570, fixed: true });
    expect(beThereBy({ id: "x", type: "dive", title: "", startTime: "10:00", meeting: { time: "11:00" } })).toBe(600);
  });
});

describe("stay warnings", () => {
  const hotel = (id: string, nights: number): Item => ({ id, type: "stay", title: `Hotel ${id}`, stay: { nights } });
  const issues = (days: Item[][], day: number) =>
    computeDayTimeline({ ...tripWith(days), startDate: "2027-05-01" }, day).entries.flatMap((e) => e.issues);

  it("flags a stay longer than what is left of the trip", () => {
    expect(issues([[hotel("a", 9)], [], [], [], []], 0)).toMatchObject([{ level: "warn", message: "9 nights, but the trip has only 4 left from this day." }]);
    expect(issues([[hotel("a", 4)], [], [], [], []], 0)).toEqual([]);
    // Staying on after the last day is one night at least.
    expect(issues([[], [hotel("a", 1)]], 1)).toEqual([]);
  });

  it("flags a night booked twice, but only notes a night away during a longer stay", () => {
    expect(issues([[hotel("a", 2)], [hotel("b", 1)], []], 1)).toMatchObject([{ level: "warn" }]);
    expect(issues([[hotel("a", 3)], [hotel("b", 1)], [], []], 1)).toMatchObject([{ level: "info" }]);
    expect(issues([[hotel("a", 1)], [hotel("b", 1)], []], 1)).toEqual([]);
  });
});

describe("when to set off", () => {
  it("is known for a fixed time and rounded to five minutes early", () => {
    const stay: Item = { id: "s", type: "stay", title: "Hotel" };
    const tour: Item = { id: "t", type: "activity", title: "Tour", startTime: "08:00" };
    const trip = tripWith([[stay], [tour]]);
    trip.legs[legKey("s", "t")] = { mode: "FERRY", manualMin: 22 };
    expect(fixedDayStart(computeDayTimeline(trip, 1))).toEqual({ start: 480 });
    expect(computeDayTimeline(trip, 1).entries[0].leaveBy).toBe(455);
    expect(fixedDayStart(computeDayTimeline(tripWith([[{ ...tour, startTime: undefined }]]), 0))).toBeUndefined();
  });

  it("never lets a card end before it starts", () => {
    const flight: Item = { id: "f", type: "transport", title: "Flight", startTime: "23:30", durationMin: -50 };
    const [entry] = computeDayTimeline(tripWith([[flight]]), 0).entries;
    expect(entry.end).toBe(entry.start);
    expect(entry.issues[0].level).toBe("warn");
  });
});

describe("flights", () => {
  const hotel: Item = { id: "h", type: "stay", title: "Hotel", stay: { nights: 1 }, location: { lat: 0, lng: 0 } };
  const flight = (startTime: string, extra: Partial<Item> = {}, id = "f"): Item => ({
    id,
    type: "transport",
    title: id,
    startTime,
    durationMin: 120,
    location: { lat: 0, lng: 0.1 },
    transport: { kind: "flight" },
    ...extra,
  });
  const dayOf = (item: Item) => {
    const trip = tripWith([[hotel], [item]]);
    trip.legs[legKey("h", item.id)] = { mode: "BOAT", manualMin: 20 };
    return computeDayTimeline(trip, 1).entries[0];
  };

  it("leave time for the airport, the card's own or two hours", () => {
    expect(dayOf(flight("06:00")).leaveBy).toBe(3 * 60 + 40);
    expect(dayOf(flight("06:00", { transport: { kind: "flight", airportMin: 60 } })).leaveBy).toBe(4 * 60 + 40);
    expect(dayOf(flight("06:00", { transport: { kind: "ferry" } })).leaveBy).toBe(5 * 60 + 40);
    // A meeting time says it already.
    expect(dayOf(flight("06:00", { meeting: { time: "05:00" } })).leaveBy).toBe(4 * 60 + 40);
  });

  it("in the small hours are left for the evening before", () => {
    const { leaveBy } = dayOf(flight("01:00"));
    expect(leaveBy).toBe(-80);
    expect(leaveByText(leaveBy!, "en")).toBe("leave by 22:40 (the evening before)");
  });

  it("warn when there is little time at the airport, but not when changing planes", () => {
    const sight: Item = { id: "s", type: "place", title: "S", durationMin: 60 };
    const tight = tripWith([[sight, flight("11:00")]]); // free from 10:00
    tight.legs[legKey("s", "f")] = { mode: "BOAT", manualMin: 10 };
    expect(computeDayTimeline(tight, 0).entries[1].issues[0].message).toMatch(/only 50 min before departure – 2h planned/);
    const change = tripWith([[flight("08:00", {}, "one"), flight("11:00", {}, "two")]]);
    expect(computeDayTimeline(change, 0).entries[1].issues).toEqual([]);
  });

  it("without an arrival time say so instead of showing one", () => {
    const entry = dayOf(flight("14:30", { durationMin: undefined }));
    expect(endText(entry)).toBe("?");
    expect(entry.issues[0]).toMatchObject({ level: "warn" });
  });
});

describe("legDistance", () => {
  const at = (id: string, lat: number): Item => ({ id, type: "place", title: id, location: { lat, lng: 14.5 } }) as Item;
  const a = at("a", 35.9);
  const b = at("b", 35.902);
  const trip = (leg?: Trip["legs"][string]): Trip => ({ ...tripWith([[a, b]]), legs: leg ? { [legKey("a", "b")]: leg } : {} });

  it("is the route's, or about the straight line's until there is one", () => {
    const key = routeKey("WALK", a.location!, b.location!);
    expect(legDistance(trip({ mode: "WALK", result: { key, durationSec: 360, distanceM: 450 } }), a, b, "en")).toBe("450 m");
    expect(legDistance(trip({ mode: "WALK" }), a, b, "en")).toBe("~300 m");
    expect(legDistance(trip({ mode: "WALK" }), a, at("b", 36), "pl")).toBe("~14 km");
  });

  it("is not guessed for a ferry or without a place", () => {
    expect(legDistance(trip({ mode: "FERRY" }), a, b, "en")).toBeUndefined();
    expect(legDistance(trip({ mode: "WALK" }), a, { ...b, location: undefined }, "en")).toBeUndefined();
  });
});
