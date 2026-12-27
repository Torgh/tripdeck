import { describe, expect, it } from "vitest";
import { readTripUrl, tripQuery } from "./tripUrl";

const read = (query: string) => readTripUrl(new URLSearchParams(query));

describe("the address of a trip's page", () => {
  it("is only the trip's id when nothing is picked or open", () => {
    expect(tripQuery("t1", { days: [], tab: "board", dialog: null })).toBe("?id=t1");
    expect(read("?id=t1")).toEqual({ days: [], tab: "board", dialog: undefined });
  });

  it("brings back the days, the map and the open dialog", () => {
    const view = { days: ["d2", "d1"], tab: "map" as const, dialog: { kind: "budget" as const } };
    expect(read(tripQuery("t1", view))).toEqual(view);
  });

  it("brings back a card's details", () => {
    const view = { days: [], tab: "board" as const, dialog: { kind: "item" as const, itemId: "a&b" } };
    expect(read(tripQuery("t1", view))).toEqual(view);
  });

  it("leaves out dialogs that hold something typed, and ignores unknown values", () => {
    expect(tripQuery("t1", { days: [], tab: "board", dialog: { kind: "editor" } })).toBe("?id=t1");
    expect(read("?id=t1&open=editor&tab=x&days=")).toEqual({ days: [], tab: "board", dialog: undefined });
  });
});
