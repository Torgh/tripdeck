import { describe, expect, it } from "vitest";
import { tripBudget, tripSpending } from "./money";
import { isTravellerUsed, mainPayerOf, travellerNamed, tripSplit } from "./split";
import { tripWith } from "./testUtils";
import type { Expense, Trip } from "./types";

const people = { a: { id: "a", name: "Ala" }, b: { id: "b", name: "Bartek" }, c: { id: "c", name: "Celina" } };
const expense = (id: string, amount: string, more: Partial<Expense> = {}): Expense => ({ id, amount, kind: "food", createdAt: id, ...more });
const trip = (expenses: Expense[], more: Partial<Trip> = {}): Trip => ({
  ...tripWith([[{ id: "h", type: "stay", title: "Hotel", stay: { nights: 1 }, booking: { price: "€90", paid: true, paidBy: "a" } }]]),
  travellers: people,
  expenses: Object.fromEntries(expenses.map((e) => [e.id, e])),
  ...more,
});
const split = (t: Trip) => {
  const budget = tripBudget(t);
  return tripSplit(t, budget, tripSpending(t, budget));
};
const owed = (t: Trip) => split(t)!.transfers.map((x) => `${x.from.name}→${x.to.name} ${x.amount.toFixed(2)}`);

describe("tripSplit", () => {
  it("shares paid bookings and expenses equally, or among those named", () => {
    const t = trip([expense("1", "€30", { paidBy: "b" }), expense("2", "€20", { paidBy: "c", sharedBy: ["b", "c"] })]);
    // 90 + 30 among three = 40 each; 20 among Bartek and Celina = 10 each.
    expect(split(t)!.balances.map((b) => [b.traveller.name, b.paid, b.share])).toEqual([["Ala", 90, 40], ["Bartek", 30, 50], ["Celina", 20, 50]]);
    expect(owed(t)).toEqual(["Celina→Ala 30.00", "Bartek→Ala 20.00"]);
  });

  it("is settled by paying back, which costs the trip nothing", () => {
    const t = trip([expense("1", "€30", { paidBy: "b", sharedBy: ["a"], settlement: true }), expense("2", "€30", { paidBy: "c", sharedBy: ["a"], settlement: true })]);
    expect(owed(t)).toEqual([]);
    expect(tripSpending(t, tripBudget(t)).spent).toBe(90);
  });

  it("leaves out what nobody is named for, and rounding", () => {
    expect(split(trip([expense("1", "€15")]))!.unassigned).toBe(15);
    expect(owed(trip([expense("1", "€100", { paidBy: "b" }), expense("2", "€10", { paidBy: "a" })]))).toHaveLength(2);
    expect(split(trip([], { travellers: { a: people.a } }))).toBeUndefined();
  });

  it("knows who is named in the costs", () => {
    const t = trip([expense("1", "€15", { sharedBy: ["b"] })]);
    expect(["a", "b", "c"].map((id) => isTravellerUsed(t, id))).toEqual([true, true, false]);
    expect(travellerNamed(t, " ala")?.id).toBe("a");
  });

  it("counts what names nobody as paid by the main payer", () => {
    const t = trip([expense("1", "€30"), expense("2", "€15", { paidBy: "c" })], { budget: { mainPayer: "b" } });
    expect(split(t)!.balances.map((b) => b.paid)).toEqual([90, 30, 15]);
    expect(split(t)!.unassigned).toBe(0);
    expect(isTravellerUsed(t, "b")).toBe(true);
    // Gone from the travellers: nobody again.
    expect(mainPayerOf({ ...t, budget: { mainPayer: "x" } })).toBeUndefined();
    expect(split({ ...t, budget: { mainPayer: "x" } })!.unassigned).toBe(30);
  });
});
