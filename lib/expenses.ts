import { parsePrice, type Money } from "./money";
import { newId } from "./tripOps";
import type { Expense, ExpenseKind, Trip } from "./types";

/** The currency of the trip's latest expense: in Thailand the next one is most likely in baht again. */
export function lastCurrency(trip: Pick<Trip, "expenses">): string | undefined {
  const latest = Object.values(trip.expenses ?? {})
    .filter((e) => !e.settlement)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .find((e) => parsePrice(e.amount)?.currency);
  return parsePrice(latest?.amount)?.currency;
}

/** What was typed as an expense; undefined until there is an amount. A currency in the amount ("15 €") wins over the chosen one. */
export function newExpense(draft: {
  amount: string;
  currency: string;
  dayId: string;
  kind: ExpenseKind;
  note: string;
  paidBy?: string;
  sharedBy: string[];
}): { expense: Expense; money: Money } | undefined {
  const typed = parsePrice(draft.amount);
  if (!typed?.amount) return undefined;
  const amount = typed.currency ? draft.amount.trim() : `${draft.amount.trim()} ${draft.currency}`;
  const money = parsePrice(amount);
  if (!money?.currency) return undefined;
  const expense: Expense = {
    id: newId(),
    amount,
    kind: draft.kind,
    createdAt: new Date().toISOString(),
    ...(draft.dayId ? { dayId: draft.dayId } : {}),
    ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
    ...(draft.paidBy ? { paidBy: draft.paidBy } : {}),
    ...(draft.sharedBy.length ? { sharedBy: draft.sharedBy } : {}),
  };
  return { expense, money };
}
