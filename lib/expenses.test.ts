import { describe, expect, it } from "vitest";
import { lastCurrency, newExpense } from "./expenses";

const draft = { amount: "", currency: "THB", dayId: "d1", kind: "food" as const, note: " Pad thai ", sharedBy: [] };

describe("newExpense", () => {
  it("needs only an amount: the currency chosen goes with it", () => {
    expect(newExpense({ ...draft, amount: "120" })).toMatchObject({ expense: { amount: "120 THB", dayId: "d1", note: "Pad thai" }, money: { amount: 120, currency: "THB" } });
    expect(newExpense({ ...draft, amount: "12,50" })?.money).toEqual({ amount: 12.5, currency: "THB" });
  });

  it("takes a currency typed with the amount", () => {
    expect(newExpense({ ...draft, amount: "15 €" })).toMatchObject({ expense: { amount: "15 €" }, money: { amount: 15, currency: "EUR" } });
  });

  it("waits for an amount", () => {
    for (const amount of ["", "abc", "0"]) expect(newExpense({ ...draft, amount })).toBeUndefined();
  });
});

it("remembers the currency spent in last, not one paid back in", () => {
  const e = (id: string, amount: string, createdAt: string, settlement?: boolean) => ({ id, amount, kind: "food" as const, createdAt, settlement });
  expect(lastCurrency({ expenses: { a: e("a", "10 €", "2027-01-01"), b: e("b", "200 THB", "2027-01-02"), c: e("c", "5 PLN", "2027-01-03", true) } })).toBe("THB");
  expect(lastCurrency({})).toBeUndefined();
});
