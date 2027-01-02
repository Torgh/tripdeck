import { isOverLimit, limitUsed, withCurrency } from "./money";
import { describe, expect, it } from "vitest";
import { budgetCurrency, budgetLine, budgetSummary, convert, foreignCurrencies, formatMoney, parsePrice, priceText, tripBudget, tripSpending, type Rates } from "./money";
import { tripWith } from "./testUtils";
import type { Item, ItemType } from "./types";

const card = (id: string, price?: string, extra: { type?: ItemType; paid?: boolean } = {}): Item => ({
  id,
  type: extra.type ?? "activity",
  title: id,
  booking: price ? { price, paid: extra.paid } : undefined,
});

// 1 EUR = 38 THB = 4.25 PLN
const rates: Rates = { base: "EUR", date: "2026-10-22", rates: { THB: 38, PLN: 4.25 } };

describe("parsePrice", () => {
  it.each([
    ["€189", 189, "EUR"],
    ["1 500 THB", 1500, "THB"],
    ["THB 1,500", 1500, "THB"],
    ["฿1,200", 1200, "THB"],
    ["300 zł", 300, "PLN"],
    ["300 PLN", 300, "PLN"],
    ["1500 thb", 1500, "THB"],
    ["$1,234.50", 1234.5, "USD"],
    ["US$ 99", 99, "USD"],
    ["1.234,56 €", 1234.56, "EUR"],
    ["12,50 EUR", 12.5, "EUR"],
    ["1.200 EUR", 1200, "EUR"],
    ["CHF 1'250", 1250, "CHF"],
    ["2 500 baht", 2500, "THB"],
    ["€35 pp, €70 total", 70, "EUR"],
    ["2 × €35", 35, "EUR"],
    ["€30 2 people", 30, "EUR"],
  ])("%s", (text, amount, currency) => {
    expect(parsePrice(text)).toEqual({ amount, currency });
  });

  it("keeps an amount without a currency, and reads free as zero", () => {
    expect(parsePrice("1500")).toEqual({ amount: 1500, currency: undefined });
    expect(parsePrice("70 all inclusive")).toEqual({ amount: 70, currency: undefined });
    expect(parsePrice("Free")).toEqual({ amount: 0 });
  });

  it("is null without a number", () => {
    expect(parsePrice("pay at the hotel")).toBeNull();
    expect(parsePrice("")).toBeNull();
    expect(parsePrice(undefined)).toBeNull();
  });
});

describe("convert and formatMoney", () => {
  it("converts with the rates of the same base, and only those", () => {
    expect(convert({ amount: 380, currency: "THB" }, "EUR", rates)).toBe(10);
    expect(convert({ amount: 5, currency: "EUR" }, "EUR")).toBe(5);
    expect(convert({ amount: 5, currency: "VND" }, "EUR", rates)).toBeUndefined();
    expect(convert({ amount: 380, currency: "THB" }, "PLN", rates)).toBeUndefined();
  });

  it("shows whole units from 100 up", () => {
    expect(formatMoney(1234.4, "EUR")).toBe("€1,234");
    expect(formatMoney(12.5, "EUR")).toBe("€12.50");
    expect(formatMoney(1500, "THB")).toBe("฿1,500");
    // Pesos are not US dollars.
    expect(formatMoney(600, "MXN")).toBe("MX$600");
    expect(formatMoney(600, "USD")).toBe("$600");
  });

  it("writes amounts the way the language does", () => {
    // Intl puts non-breaking spaces between the digits and the currency.
    const plain = (amount: number, currency: string, lang: "pl" | "es") => formatMoney(amount, currency, lang).replace(/\s/g, " ");
    expect(plain(1307, "EUR", "pl")).toBe("1307 €");
    expect(plain(12307, "PLN", "pl")).toBe("12 307 zł");
    expect(plain(12.5, "EUR", "pl")).toBe("12,50 €");
    expect(plain(12307, "EUR", "es")).toBe("12.307 €");
    expect(plain(600, "MXN", "pl")).toBe("600 MXN");
  });
});

describe("priceText", () => {
  const pl = (text: string) => priceText(text, "pl").replace(/\s/g, " ");
  it("writes a plain price like the other amounts, to the cent", () => {
    expect(pl("€35")).toBe("35 €");
    expect(pl("189.50 EUR")).toBe("189,50 €");
    expect(pl("1 500 zł")).toBe("1500 zł");
    expect(priceText("35 €", "en")).toBe("€35");
  });

  it("leaves a price that says more, or names no currency, as typed", () => {
    for (const text of ["€35 pp", "from $20", "~€35", "€35 pp, €70 total", "1500", "Free", "ask at the desk"]) expect(pl(text)).toBe(text);
  });
});

describe("tripBudget", () => {
  it("adds up the days in the trip's currency, paid apart, per day and per kind of card", () => {
    const trip = tripWith([
      [card("hotel", "€420", { type: "stay", paid: true }), card("tour", "1 900 THB")],
      [card("dinner", "€40", { type: "food" }), card("museum")],
    ]);
    trip.items.boat = card("boat", "€99");
    trip.ideas.push("boat");
    const b = tripBudget(trip, rates);
    expect(b.currency).toBe("EUR");
    expect(b.lines.map((l) => [l.item.id, l.converted])).toEqual([
      ["hotel", 420],
      ["tour", 50],
      ["dinner", 40],
    ]);
    expect(b.total).toBe(510);
    expect(b.paid).toBe(420);
    expect(b.byDay).toEqual([470, 40]);
    expect(b.byType).toEqual({ stay: 420, activity: 50, food: 40 });
    expect(b.ideas.map((l) => l.item.id)).toEqual(["boat"]);
    expect(budgetSummary(b)).toBe("€510 · €420 paid · €90 to pay");
  });

  it("spreads a stay over its nights and keeps a return flight off the days", () => {
    const flight = (id: string, price?: string): Item => ({ ...card(id, price, { type: "transport" }), booking: { price, reference: "9xzt3l" } });
    const hotel = { ...card("hotel", "€300", { type: "stay" }), stay: { nights: 3 } };
    // The last night runs past the end of the plan: what is left stays on the last day.
    const late = { ...card("late", "€100", { type: "stay" }), stay: { nights: 4 } };
    const trip = tripWith([[flight("out", "€1,000"), hotel], [card("dinner", "€40", { type: "food" })], [], [late, { ...flight("back"), booking: { reference: "9XZT3L " } }]]);
    const b = tripBudget(trip, rates);
    expect(b.total).toBe(1440);
    expect(b.tripWide).toBe(1000);
    expect(b.byDay).toEqual([100, 140, 100, 100]);
    expect(b.lines.map((l) => l.item.id)).toEqual(["out", "hotel", "dinner", "late"]);
  });

  it("leaves out prices without a currency or without a rate, and says so", () => {
    const trip = tripWith([[card("a", "€10"), card("b", "1500"), card("c", "100 VND")]]);
    const b = tripBudget(trip, rates);
    expect(b.total).toBe(10);
    expect(b.noCurrency.map((n) => n.item.id)).toEqual(["b"]);
    expect(b.unconverted).toEqual(["VND"]);
    // Offline, before any rates arrived.
    expect(tripBudget({ ...trip, budget: { currency: "THB" } }).unconverted).toEqual(["EUR", "VND"]);
  });

  it("uses the chosen currency and limit, else the most used currency", () => {
    const trip = tripWith([[card("a", "€10"), card("b", "380 THB"), card("c", "760 THB")]]);
    expect(budgetCurrency(trip)).toBe("THB");
    expect(foreignCurrencies(trip, "THB")).toEqual(["EUR"]);
    trip.budget = { currency: "EUR", limit: 25 };
    const b = tripBudget(trip, rates);
    expect(b.total).toBe(40);
    expect(budgetSummary(b)).toBe("€40 · €15 over €25");
    expect(budgetCurrency(tripWith([[card("x")]]))).toBe("EUR");
  });
});

describe("payments on site", () => {
  const cenote = (id: string, onSite: string, cash = true): Item => ({
    id,
    type: "dive",
    title: id,
    booking: { price: "€150", paid: true, onSite, cash },
  });

  it("counts them as still to pay and lists the cash to bring per currency and day", () => {
    const trip = tripWith([[cenote("pit", "600 THB")], [cenote("angelita", "760 THB"), cenote("park", "€5", false)]]);
    const b = tripBudget(trip, rates);
    expect(b.lines.map((l) => [l.item.id, l.onSite ?? false, l.converted])).toEqual([
      ["pit", false, 150],
      ["pit", true, 600 / 38],
      ["angelita", false, 150],
      ["angelita", true, 20],
      ["park", false, 150],
      ["park", true, 5],
    ]);
    expect(b.paid).toBe(450);
    expect(b.total).toBeCloseTo(450 + 600 / 38 + 20 + 5);
    // Only the cash-only ones, in their own currency.
    expect(b.cash).toEqual([
      {
        currency: "THB",
        amount: 1360,
        byDay: [
          { dayIndex: 0, amount: 600 },
          { dayIndex: 1, amount: 760 },
        ],
      },
    ]);
    expect(foreignCurrencies({ ...trip, budget: { currency: "EUR" } }, "EUR")).toEqual(["THB"]);
  });

  it("says when an on-site amount has no currency", () => {
    const b = tripBudget(tripWith([[cenote("x", "600")]]), rates);
    expect(b.noCurrency).toEqual([expect.objectContaining({ text: "600" })]);
    expect(b.cash).toEqual([]);
  });
});

describe("tripSpending", () => {
  it("adds paid bookings and expenses, against the plan, per day and kind", () => {
    const trip = tripWith([[card("hotel", "€420", { type: "stay", paid: true }), card("tour", "1 900 THB")], []]);
    const [d1, d2] = trip.days.map((d) => d.id);
    trip.expenses = {
      b: { id: "b", dayId: d2, amount: "380 THB", kind: "food", createdAt: "2027-01-02T10:00:00Z" },
      a: { id: "a", dayId: d1, amount: "€10", kind: "transport", note: "taxi", createdAt: "2027-01-03T10:00:00Z" },
      c: { id: "c", amount: "€5", kind: "other", createdAt: "2027-01-01T10:00:00Z" },
      x: { id: "x", amount: "12", kind: "other", createdAt: "2027-01-01T10:00:00Z" },
    };
    const budget = tripBudget(trip, rates);
    const s = tripSpending(trip, budget, rates);
    expect(s.lines.map((l) => l.expense.id)).toEqual(["a", "b", "c"]);
    expect(s.expenses).toBe(25);
    expect(s.spent).toBe(445);
    expect(s.planned).toBe(470);
    expect(s.byDay).toEqual([10, 10]);
    expect(s.byKind).toEqual({ transport: 10, food: 10, other: 5 });
    expect(s.noCurrency.map((e) => e.id)).toEqual(["x"]);
    expect(foreignCurrencies({ ...trip, items: {} }, "EUR")).toEqual(["THB"]);
  });
});

describe("withCurrency", () => {
  it("adds the trip's currency to a bare number only", () => {
    expect(withCurrency("400", "EUR")).toBe("400 EUR");
    expect(withCurrency("1 500 THB", "EUR")).toBe("1 500 THB");
    expect(withCurrency("Free", "EUR")).toBe("Free");
    expect(withCurrency(undefined, "EUR")).toBeUndefined();
  });
});

describe("the limit", () => {
  it("is used up by expenses too", () => {
    const trip = tripWith([[{ id: "a", type: "stay", title: "Hotel", booking: { price: "€900" } }]]);
    trip.budget = { currency: "EUR", limit: 1000 };
    trip.expenses = { e: { id: "e", amount: "€150", kind: "food", createdAt: "2027-05-01T10:00:00Z" } };
    const budget = tripBudget(trip);
    expect(limitUsed(budget)).toBe(1050);
    expect(isOverLimit(budget)).toBe(true);
    expect(budgetLine(budget, "en")).toBe("€1,050 of €1,000");
    expect(budgetLine({ ...budget, limit: undefined }, "en")).toBe("€1,050");
    expect(budgetLine({ ...budget, limit: undefined, total: 0, expenses: 0 }, "en")).toBeUndefined();
    expect(budgetSummary(budget)).toBe("€1,050 · including €150 of expenses · €50 over €1,000");
  });
});
