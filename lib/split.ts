import type { Budget, Spending } from "./money";
import { participantsOf } from "./participants";
import { bookingParts } from "./sharedBooking";
import type { Booking, Expense, Item, Traveller, Trip } from "./types";

/** One person's side of the shared costs, in the budget's currency. */
export interface Balance {
  traveller: Traveller;
  paid: number;
  /** Their part of what was paid for. */
  share: number;
  /** paid − share: above zero, the others owe them. */
  balance: number;
}

export interface Transfer {
  from: Traveller;
  to: Traveller;
  amount: number;
}

export interface Split {
  balances: Balance[];
  /** The payments that settle it all, as few as it takes going from the largest down. */
  transfers: Transfer[];
  /** Paid, but nobody says by whom and nobody pays by default: not split. */
  unassigned: number;
}

/** Below a cent is rounding, not a debt. */
const CENT = 0.005;

export const travellersOf = (trip: Pick<Trip, "travellers">): Traveller[] => Object.values(trip.travellers ?? {});

/** Who paid what names nobody; undefined when that was not said. */
export const mainPayerOf = (trip: Pick<Trip, "travellers" | "budget">): Traveller | undefined =>
  trip.budget?.mainPayer ? trip.travellers?.[trip.budget.mainPayer] : undefined;

/** Who owes whom, from the paid bookings and the expenses: paid by whom they name, else by the main payer. Nothing for one traveller. */
export function tripSplit(trip: Trip, budget: Budget, spending: Spending): Split | undefined {
  const travellers = travellersOf(trip);
  if (travellers.length < 2) return undefined;
  const sums = new Map(travellers.map((t) => [t.id, { paid: 0, share: 0 }]));
  const main = mainPayerOf(trip)?.id;
  let unassigned = 0;
  const pay = (amount: number, paidBy: string | undefined, sharedBy: string[] | undefined) => {
    const payer = sums.get(paidBy ?? main ?? "");
    if (!payer) {
      unassigned += amount;
      return;
    }
    const known = (sharedBy ?? []).filter((id) => sums.has(id));
    const among = known.length ? known : [...sums.keys()];
    payer.paid += amount;
    for (const id of among) sums.get(id)!.share += amount / among.length;
  };
  for (const line of budget.lines) {
    if (line.paid && line.converted) pay(line.converted, line.item.booking?.paidBy, sharersOf(trip, line.item));
  }
  for (const { expense, converted } of [...spending.lines, ...spending.settlements]) {
    if (converted) pay(converted, expense.paidBy, expense.sharedBy);
  }
  const balances = travellers.map((traveller) => {
    const { paid, share } = sums.get(traveller.id)!;
    return { traveller, paid, share, balance: paid - share };
  });
  return { balances, transfers: settle(balances), unassigned };
}

/** Whom a booking was for: those who take part in its cards; undefined for everybody, also when it says so. */
function sharersOf(trip: Trip, item: Item): string[] | undefined {
  if (item.booking?.sharedByAll) return undefined;
  const each = [item, ...bookingParts(trip, item.id)].map((card) => participantsOf(trip, card));
  return each.some((who) => !who) ? undefined : [...new Set(each.flatMap((who) => who ?? []))];
}

function settle(balances: Balance[]): Transfer[] {
  const left = balances.map((b) => ({ who: b.traveller, amount: b.balance }));
  const out: Transfer[] = [];
  for (;;) {
    left.sort((a, b) => a.amount - b.amount);
    const debtor = left[0];
    const creditor = left[left.length - 1];
    const amount = Math.min(-debtor.amount, creditor.amount);
    if (amount < CENT) return out;
    out.push({ from: debtor.who, to: creditor.who, amount });
    debtor.amount += amount;
    creditor.amount -= amount;
  }
}

/** Whether anything names the traveller: such a one can't be removed without spoiling the split. */
export function isTravellerUsed(trip: Trip, id: string): boolean {
  return (
    trip.budget?.mainPayer === id ||
    !!trip.emergency?.insurance?.[id] ||
    Object.values(trip.expenses ?? {}).some((e: Expense) => e.paidBy === id || e.sharedBy?.includes(id)) ||
    Object.values(trip.items).some((i) => (i.booking as Booking | undefined)?.paidBy === id || i.who?.includes(id))
  );
}

/** The traveller of that name, whatever its capitals. */
export function travellerNamed(trip: Pick<Trip, "travellers">, name: string): Traveller | undefined {
  const wanted = name.trim().toLocaleLowerCase();
  return travellersOf(trip).find((t) => t.name.toLocaleLowerCase() === wanted);
}
