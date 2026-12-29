import { describe, expect, it } from "vitest";
import type { DayForecast } from "./forecast";
import { isBooked, planB, swappedDays } from "./planB";
import { tripWith } from "./testUtils";
import { computeTripTimeline } from "./timeline";
import type { Item, Trip } from "./types";

const here = { lat: 10.09, lng: 99.83 };
const card = (id: string, type: Item["type"], more: Partial<Item> = {}): Item => ({ id, type, title: id, location: here, ...more });
const hotel = card("hotel", "stay", { stay: { nights: 3 } });
const dive = card("dive", "dive", { dive: { dives: 2, gas: "air" } });
const weather = (more: Partial<DayForecast> = {}): DayForecast => ({ date: "", code: 1, highC: 31, lowC: 25, rainMm: 0, windKmh: 10, waveM: 0.4, ...more });
const rough = weather({ waveM: 2.2 });
const wet = weather({ code: 65, rainMm: 30, rainPct: 90 });

function plan(days: Item[][], forecasts: (DayForecast | undefined)[], ideas: Item[] = [], from = 0) {
  const trip: Trip = tripWith(days);
  for (const i of ideas) {
    trip.items[i.id] = i;
    trip.ideas.push(i.id);
  }
  const map = new Map(trip.days.flatMap((d, i) => (forecasts[i] ? [[d.id, forecasts[i]!] as const] : [])));
  return { trip, at: (day: number) => planB(trip, computeTripTimeline(trip), day, map, from) };
}

describe("plan B", () => {
  it("has nothing to say on a good day", () => {
    expect(plan([[hotel, dive]], [weather()]).at(0)).toBeUndefined();
  });

  it("swaps a dive with a calm day nearby whose plans do not need the sea", () => {
    const beach = card("beach", "place");
    const { trip, at } = plan([[hotel], [dive], [beach], []], [weather(), rough, weather({ code: 2 }), weather()]);
    expect(at(1)?.swap?.dayIndex).toBe(0);
    // The day the hotel starts keeps it; only what one does moves.
    const next = swappedDays(trip, 1, 2);
    expect([next[trip.days[1].id], next[trip.days[2].id]]).toEqual([["beach"], ["dive"]]);
    expect(swappedDays(trip, 0, 1)[trip.days[0].id]).toEqual(["dive", "hotel"]);
  });

  it("leaves booked things and days gone by alone", () => {
    const booked = { ...dive, booking: { provider: "Divers", status: "confirmed" as const } };
    const p = plan([[hotel], [booked], []], [weather(), rough, weather()]).at(1);
    expect(p).toMatchObject({ booked: true });
    expect(p?.swap).toBeUndefined();
    expect(plan([[hotel], [dive]], [weather(), rough], [], 1).at(1)?.swap).toBeUndefined();
    expect(isBooked({ ...dive, booking: { status: "todo", provider: "Divers" } })).toBe(false);
  });

  it("does not send plans into the same bad weather, nor to another island", () => {
    expect(plan([[hotel, dive], [card("d2", "dive", { dive: { dives: 1, gas: "air" } })]], [rough, weather()]).at(0)?.swap).toBeUndefined();
    expect(plan([[hotel, dive], [card("far", "place", { location: { lat: 13.7, lng: 100.5 } }), card("h2", "stay", { location: { lat: 13.7, lng: 100.5 }, stay: { nights: 1 } })]], [rough, weather()]).at(0)?.swap).toBeUndefined();
    expect(plan([[card("walk", "place")], [card("town", "place", { location: { lat: 13.7, lng: 100.5 } })]], [wet, weather()]).at(0)?.swap).toBeUndefined();
  });

  it("never moves a dive to just before a flight", () => {
    const home = card("home", "transport", { startTime: "06:00", transport: { kind: "flight" } });
    const at = { ...dive, startTime: "09:00", durationMin: 240 };
    // The day after next is free and calm, but the plane leaves the next morning.
    expect(plan([[hotel], [at], [], [home]], [undefined, rough, weather(), weather()]).at(1)?.swap).toBeUndefined();
    expect(plan([[hotel], [at], [], [], [home]], [undefined, rough, weather(), weather(), weather()]).at(1)?.swap?.dayIndex).toBe(2);
  });

  it("offers ideas the weather does not spoil", () => {
    const museum = card("museum", "place", { place: { primaryType: "museum" } });
    const view = card("view", "place");
    const wreck = card("wreck", "dive", { dive: { dives: 1, gas: "air" } });
    expect(plan([[hotel, card("walk", "place")]], [wet], [view, museum, wreck]).at(0)?.ideas.map((i) => i.item.id)).toEqual(["museum"]);
    expect(plan([[hotel, dive]], [rough], [view, museum, wreck]).at(0)?.ideas.map((i) => i.item.id)).toEqual(["view", "museum"]);
  });
});
