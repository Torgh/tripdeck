import { describe, expect, it, vi } from "vitest";
import { followMapsLink, isShortMapsLink, readMapsUrl } from "./mapsLink";
import { searchOrOpenLink } from "./placeSearch";
import type { PlaceResult } from "./server/google";

const SHORT = "https://maps.app.goo.gl/abc123";

describe("isShortMapsLink", () => {
  it("knows the links Maps' Share button gives", () => {
    expect(isShortMapsLink(SHORT)).toBe(true);
    expect(isShortMapsLink("https://goo.gl/maps/xyz")).toBe(true);
    expect(isShortMapsLink("https://goo.gl/other")).toBe(false);
    expect(isShortMapsLink("https://maps.app.goo.gl.evil.example/abc")).toBe(false);
    expect(isShortMapsLink("Su Nuraxi")).toBe(false);
  });
});

describe("readMapsUrl", () => {
  it("reads the name and the spot", () => {
    expect(readMapsUrl("https://www.google.com/maps/place/Su+Nuraxi/@39.7058,8.9905,17z/data=!3d39.70583!4d8.99055")).toEqual({
      name: "Su Nuraxi",
      point: { lat: 39.70583, lng: 8.99055 },
    });
  });
  it("reads a link with only a name, as the phone app shares them", () => {
    expect(readMapsUrl("https://maps.google.com?q=Fort+St.+Elmo,+Valletta&ftid=0x1:0x2")).toEqual({ name: "Fort St. Elmo, Valletta", point: undefined });
  });
  it("looks past the cookie question", () => {
    const map = "https://www.google.com/maps/place/Duomo/@39.2,9.1,17z";
    expect(readMapsUrl(`https://consent.google.com/ml?continue=${encodeURIComponent(map)}&gl=PL`)?.name).toBe("Duomo");
  });
  it("does not take a dropped pin's coordinates for a name", () => {
    expect(readMapsUrl("https://www.google.com/maps/search/39.70583,+8.99055?entry=tts")?.name).toBeUndefined();
  });
  it("reads only Google's addresses", () => {
    expect(readMapsUrl("https://example.com/maps/place/X/@1,2,3z")).toBeUndefined();
    expect(readMapsUrl("https://google.evil.com/maps/place/X/@1,2,3z")).toBeUndefined();
  });
});

describe("followMapsLink", () => {
  it("never asks an address that is not Google's", async () => {
    const next = vi.fn(async () => "http://127.0.0.1:3000/api/trips");
    expect(await followMapsLink(SHORT, next)).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
  });
  it("gives up on a circle", async () => {
    expect(await followMapsLink(SHORT, async () => SHORT)).toBeUndefined();
  });
});

describe("searchOrOpenLink", () => {
  const nextUrl = async () => "https://www.google.com/maps/place/Su+Nuraxi/@39.70583,8.99055,17z";
  const place = (name: string, lat: number): PlaceResult => ({ placeId: "p", name, lat, lng: 8.99055 });

  it("searches for words as they are", async () => {
    const search = vi.fn(async () => []);
    await searchOrOpenLink("Duomo", { lang: "pl" }, search, nextUrl);
    expect(search).toHaveBeenCalledWith("Duomo", { lang: "pl" });
  });
  it("finds the place a link leads to, not a namesake elsewhere", async () => {
    const search = async () => [place("Su Nuraxi hotel", 40.5), place("Su Nuraxi", 39.7059)];
    expect((await searchOrOpenLink(SHORT, {}, search, nextUrl)).map((p) => p.name)).toEqual(["Su Nuraxi"]);
  });
  it("still gives the spot when the search finds nothing there", async () => {
    const [p] = await searchOrOpenLink(SHORT, {}, async () => [], nextUrl);
    expect(p).toMatchObject({ name: "Su Nuraxi", lat: 39.70583, lng: 8.99055 });
  });
});
