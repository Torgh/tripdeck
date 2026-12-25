import { describe, expect, it } from "vitest";
import { endLabel, journeyTitle, retitle } from "./journey";

const krk = { lat: 50.078, lng: 19.785 };
const waw = { name: "Lotnisko Chopina (WAW)", lat: 52.166, lng: 20.967 };

describe("endLabel", () => {
  it("follows a place that is somewhere else", () => {
    expect(endLabel("KRK", krk, waw)).toBe("WAW");
    expect(endLabel(undefined, undefined, waw)).toBe("WAW");
  });
  it("keeps what was typed for the same place, or before there was one", () => {
    expect(endLabel("Terminal 2", waw, waw)).toBe("Terminal 2");
    expect(endLabel("Warszawa", undefined, waw)).toBe("Warszawa");
  });
});

describe("retitle", () => {
  it("keeps up with the ends unless the title was given by hand", () => {
    expect(retitle("KRK → FCO", { from: "KRK", to: "FCO" }, { from: "WAW", to: "FCO" })).toBe("WAW → FCO");
    expect(retitle("Flight home", { from: "KRK", to: "FCO" }, { from: "WAW", to: "FCO" })).toBe("Flight home");
    expect(retitle("", undefined, { from: "WAW" })).toBe("");
    expect(journeyTitle({ from: "KRK" })).toBe("KRK");
  });
});
