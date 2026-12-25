import { describe, expect, it } from "vitest";
import { labelIn } from "./mapLabels";
import { localHours } from "./osmHours";
import { placeKindLabel } from "./placeKind";

describe("places in the app's language", () => {
  it("names what a place is", () => {
    expect(placeKindLabel("museum", "pl")).toBe("muzeum");
    expect(placeKindLabel("art_gallery", "es")).toBe("galería");
    expect(placeKindLabel("wayside_shrine", "en")).toBe("wayside shrine");
    expect(placeKindLabel("wayside_shrine", "pl")).toBe("");
    expect(placeKindLabel(undefined, "pl")).toBe("");
  });

  it("writes OpenStreetMap's opening hours out", () => {
    expect(localHours("Tu-Su 10:00-18:00;PH off", "pl")).toBe("wt.–niedz. 10:00–18:00; święta zamknięte");
    expect(localHours("Mo 09:00-12:00; Jan 01 off", "en")).toBe("Mon 09:00–12:00; Jan 01 closed");
  });

  it("puts the app's language first in map labels, and leaves road numbers alone", () => {
    const name = ["coalesce", ["get", "name_en"], ["get", "name"]];
    expect(labelIn(name, "pl")).toEqual(["coalesce", ["get", "name:pl"], name]);
    expect(labelIn(name, "en")).toBeUndefined();
    expect(labelIn(["to-string", ["get", "ref"]], "pl")).toBeUndefined();
  });
});
