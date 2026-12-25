import { expect, it } from "vitest";
import { findCards } from "./findCards";
import { tripWith } from "./testUtils";

it("finds cards by title, then by their details, whatever the accents", () => {
  const trip = tripWith([
    [{ id: "hotel", type: "stay", title: "Hotel", notes: "Obok kościoła", booking: { reference: "AB12" } }],
    [{ id: "church", type: "place", title: "Kościół Mariacki" }],
  ]);
  trip.items.idea = { id: "idea", type: "food", title: "Café Łódź" };
  trip.ideas = ["idea"];
  const ids = (q: string) => findCards(trip, q).map((f) => [f.item.id, f.dayIndex]);
  expect(ids("kosciol")).toEqual([
    ["church", 1],
    ["hotel", 0],
  ]);
  expect(ids("ab12")).toEqual([["hotel", 0]]);
  expect(ids("lodz cafe")).toEqual([["idea", -1]]);
  expect(ids("  ")).toEqual([]);
});
