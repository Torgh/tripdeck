import { describe, expect, it } from "vitest";
import { parseCoordinates } from "./geo";
import { parseSharedText } from "./shared";

describe("parseSharedText", () => {
  it("reads a place shared from Google Maps", () => {
    expect(parseSharedText("Fort St. Elmo\nValletta, Malta\nhttps://maps.app.goo.gl/abc", "Fort St. Elmo")).toEqual({
      title: "Fort St. Elmo",
      query: "Fort St. Elmo, Valletta, Malta",
      point: undefined,
      mapsLink: "https://maps.app.goo.gl/abc",
      notes: "",
    });
    expect(parseSharedText("Fort St. Elmo, Valletta https://maps.app.goo.gl/abc", "Fort St. Elmo").query).toBe("Fort St. Elmo, Valletta");
    expect(parseSharedText("https://www.google.com/maps/place/X/@35.9,14.5,17z").point).toEqual({ lat: 35.9, lng: 14.5 });
  });

  it("keeps a page's link, and a longer text whole", () => {
    expect(parseSharedText("https://example.com/tour", "Sunset tour")).toMatchObject({ title: "Sunset tour", notes: "https://example.com/tour" });
    const long = `Hello,\n${"words ".repeat(40)}`;
    expect(parseSharedText(long)).toMatchObject({ title: "Hello,", query: "Hello,", notes: long.trim() });
    expect(parseSharedText()).toEqual({ title: "", query: "", point: undefined, notes: "" });
  });

  it("takes a stray percent sign for what it is", () => {
    expect(parseCoordinates("50% off")).toBeUndefined();
    expect(parseSharedText("https://example.com/?a=50%").notes).toBe("https://example.com/?a=50%");
  });
});
