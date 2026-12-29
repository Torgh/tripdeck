import { afterEach, describe, expect, it, vi } from "vitest";
import { forecastAlert, forecastPoints, weatherIcon, type DayForecast } from "./forecast";
import { fetchForecast, toForecast } from "./forecastSource";
import { tripWith } from "./testUtils";
import type { Item } from "./types";

const at = (lat: number, lng: number) => ({ lat, lng });
// tripWith starts on 2026-06-01.
const trip = tripWith([
  [{ id: "f", type: "transport", title: "Flight", location: at(50, 20), transport: { kind: "flight", toLocation: at(35.8574, 14.4775) } }],
  [
    { id: "p", type: "place", title: "Town", location: at(35.8989, 14.5146) },
    { id: "d", type: "dive", title: "Reef", location: at(35.9871, 14.3275), dive: { dives: 2, gas: "air" } },
  ],
  [{ id: "h", type: "stay", title: "Hotel", stay: { nights: 2 }, location: at(36.04, 14.25) }],
  [],
  [{ id: "x", type: "food", title: "No place" }],
]);

describe("forecastPoints", () => {
  it("asks about each coming day's place: an arrival, the dive site with its waves, the stay", () => {
    expect(forecastPoints(trip, new Date(2026, 5, 1, 9))).toEqual([
      { dayId: trip.days[0].id, date: "2026-06-01", at: at(35.86, 14.48) },
      { dayId: trip.days[1].id, date: "2026-06-02", at: { ...at(35.99, 14.33), sea: true } },
      { dayId: trip.days[2].id, date: "2026-06-03", at: at(36.04, 14.25) },
      { dayId: trip.days[3].id, date: "2026-06-04", at: at(36.04, 14.25) },
      // Checking out that morning: still where the night was.
      { dayId: trip.days[4].id, date: "2026-06-05", at: at(36.04, 14.25) },
    ]);
  });

  it("forecasts the waves at the dive site, not at the dive centre", () => {
    const far = tripWith([[{ id: "d", type: "dive", title: "Reef", location: at(35.9871, 14.3275), dive: { dives: 2, gas: "air", siteLocation: at(36.1, 14.1) } }]]);
    expect(forecastPoints(far, new Date(2026, 5, 1, 9))[0].at).toEqual({ ...at(36.1, 14.1), sea: true });
  });

  it("leaves out days gone by, beyond the forecast, and trips without dates", () => {
    expect(forecastPoints(trip, new Date(2026, 5, 3)).map((p) => p.date)).toEqual(["2026-06-03", "2026-06-04", "2026-06-05"]);
    expect(forecastPoints(trip, new Date(2026, 4, 17)).map((p) => p.date)).toEqual(["2026-06-01"]);
    expect(forecastPoints({ ...trip, startDate: undefined }, new Date(2026, 5, 1))).toEqual([]);
  });
});

describe("forecastAlert", () => {
  const f: DayForecast = { date: "2026-06-01", code: 1, highC: 25, lowC: 18, rainMm: 0, windKmh: 10 };
  const items = (...types: Item["type"][]) => types.map((type) => ({ type }));
  it.each([
    ["a fine day", items("place", "dive"), {}, undefined],
    ["waves on a dive day", items("dive"), { waveM: 1.8 }, "sea"],
    ["the same waves without a boat", items("place"), { waveM: 1.8 }, undefined],
    ["strong wind on a dive day", items("dive"), { windKmh: 45 }, "sea"],
    ["a storm outdoors", items("place"), { code: 95 }, "storm"],
    ["a storm over dinner only", items("food", "stay"), { code: 95 }, undefined],
    ["heavy, likely rain", items("activity"), { rainMm: 14, rainPct: 80 }, "rain"],
    ["heavy but unlikely rain", items("activity"), { rainMm: 14, rainPct: 30 }, undefined],
  ])("%s", (_name, list, change, alert) => {
    expect(forecastAlert(list, { ...f, ...change })).toBe(alert);
  });

  it("draws every kind of weather", () => {
    expect([0, 2, 3, 45, 53, 63, 73, 81, 86, 96].map(weatherIcon)).toEqual(["☀️", "🌤️", "☁️", "🌫️", "🌦️", "🌧️", "🌨️", "🌦️", "🌨️", "⛈️"]);
  });
});

describe("fetchForecast", () => {
  const daily = {
    time: ["2026-06-01", "2026-06-02", "2026-06-03"],
    weather_code: [80, 3, null],
    temperature_2m_max: [24.6, 25, null],
    temperature_2m_min: [18.2, 18, null],
    precipitation_sum: [4.5, 0, null],
    precipitation_probability_max: [73, null, null],
    wind_speed_10m_max: [12.9, 30, null],
  };
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the days that have a forecast, with waves where there are any", () => {
    expect(toForecast(daily, { time: ["2026-06-01"], wave_height_max: [1.18] })).toEqual([
      { date: "2026-06-01", code: 80, highC: 25, lowC: 18, rainMm: 4.5, rainPct: 73, windKmh: 13, waveM: 1.18 },
      { date: "2026-06-02", code: 3, highC: 25, lowC: 18, rainMm: 0, windKmh: 30 },
    ]);
  });

  it("still gives the weather when the sea has no data, and says when it is offline", async () => {
    const ask = vi.fn(async (url: string) => (url.includes("marine") ? new Response("{}", { status: 400 }) : Response.json({ daily })));
    vi.stubGlobal("fetch", ask);
    expect(await fetchForecast({ ...at(20.6, -87.1), sea: true })).toHaveLength(2);
    expect(ask).toHaveBeenCalledTimes(2);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(fetchForecast(at(1, 2))).rejects.toMatchObject({ status: 503 });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    await expect(fetchForecast(at(1, 2))).rejects.toMatchObject({ status: 502 });
  });
});

describe("the way home", () => {
  it("shows the weather where one leaves from, not at home", () => {
    const back = tripWith([
      [{ id: "h", type: "stay", title: "Hotel", stay: { nights: 1 }, location: at(36, 14) }],
      [{ id: "f", type: "transport", title: "Home", location: at(35.86, 14.48), transport: { kind: "flight", toLocation: at(50, 20) } }],
    ]);
    expect(forecastPoints(back, new Date(2026, 5, 2)).map((p) => p.at)).toEqual([at(36, 14)]);
  });
});
