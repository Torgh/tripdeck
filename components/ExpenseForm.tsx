"use client";

import { useState } from "react";
import { newExpense, lastCurrency } from "@/lib/expenses";
import { todayIndex, tripDayTitle } from "@/lib/itinerary";
import { formatMoney, parsePrice, RATE_CURRENCIES } from "@/lib/money";
import { mainPayerOf, travellersOf } from "@/lib/split";
import { useStore } from "@/lib/store";
import { EXPENSE_ICON, EXPENSE_KINDS, type Expense, type ExpenseKind, type Traveller, type Trip } from "@/lib/types";
import { undoable } from "@/lib/undo";
import { useLang, useT } from "@/lib/useLang";
import { Modal } from "./Modal";

/** Who paid last on this device: usually the one holding it. */
const payerKey = (tripId: string) => `tripdeck.payer.${tripId}`;
function savedPayer(trip: Trip): string | undefined {
  try {
    const id = localStorage.getItem(payerKey(trip.id));
    return id && trip.travellers?.[id] ? id : undefined;
  } catch {
    return undefined;
  }
}
function savePayer(tripId: string, id: string | undefined) {
  try {
    if (id) localStorage.setItem(payerKey(tripId), id);
    else localStorage.removeItem(payerKey(tripId));
  } catch {
    // Private storage unavailable: it is only asked again.
  }
}

/** "15 €" → "15": the currency is chosen beside it. */
function bareAmount(amount: string): string {
  return parsePrice(amount)?.currency ? (amount.match(/\d(?:[\d\s.,'’]*\d)?/)?.[0] ?? amount) : amount;
}

/** Money spent on the way. The amount is enough: today, the currency used last and who paid last are filled in. */
export function ExpenseForm({
  trip,
  currency,
  day,
  autoFocus,
  expense: edited,
  onAdded,
}: {
  trip: Trip;
  /** The budget's, for the first expense. */
  currency: string;
  /** The day it is for; today when not given. */
  day?: number;
  autoFocus?: boolean;
  /** One to change, instead of a new one. */
  expense?: Expense;
  onAdded?: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const travellers = travellersOf(trip);
  const [draft, setDraft] = useState(() => ({
    amount: edited ? bareAmount(edited.amount) : "",
    currency: parsePrice(edited?.amount)?.currency ?? lastCurrency(trip) ?? currency,
    dayId: edited ? (trip.days.some((d) => d.id === edited.dayId) ? edited.dayId! : "") : trip.days[day ?? todayIndex(trip, new Date()) ?? -1]?.id ?? "",
    kind: edited?.kind ?? ("food" as ExpenseKind),
    note: edited?.note ?? "",
    paidBy: edited ? edited.paidBy : savedPayer(trip),
    sharedBy: edited?.sharedBy ?? [],
  }));
  const set = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }));
  const toggle = (id: string) => set({ sharedBy: draft.sharedBy.includes(id) ? draft.sharedBy.filter((x) => x !== id) : [...draft.sharedBy, id] });
  const shared = travellers.length > 1;
  const ready = newExpense({ ...draft, ...(shared ? {} : { paidBy: undefined, sharedBy: [] }) });
  const currencies: string[] = (RATE_CURRENCIES as readonly string[]).includes(draft.currency) ? [...RATE_CURRENCIES] : [draft.currency, ...RATE_CURRENCIES];

  const add = () => {
    if (!ready) return;
    const { money } = ready;
    const { trips, updateTrip } = useStore.getState();
    if (edited) {
      // The same one, where it was in the list.
      const expense = { ...ready.expense, id: edited.id, createdAt: edited.createdAt, ...(edited.settlement ? { settlement: edited.settlement } : {}) };
      undoable(trip.id, t("undo.expenseChanged"), () => updateTrip(trip.id, { expenses: { ...trips[trip.id]?.expenses, [edited.id]: expense } }));
      onAdded?.();
      return;
    }
    const { expense } = ready;
    undoable(trip.id, t("undo.expenseAdded", { amount: formatMoney(money.amount, money.currency!, lang, true) }), () =>
      updateTrip(trip.id, { expenses: { ...trips[trip.id]?.expenses, [expense.id]: expense } }),
    );
    if (shared) savePayer(trip.id, draft.paidBy);
    set({ amount: "", note: "", sharedBy: [] });
    onAdded?.();
  };

  return (
    <form
      className="expense-form"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <input
        className="expense-amount"
        value={draft.amount}
        inputMode="decimal"
        autoFocus={autoFocus}
        placeholder={t("budgetDialog.expenseAmount")}
        aria-label={t("budgetDialog.expenseAmount")}
        onChange={(e) => set({ amount: e.target.value })}
      />
      <select value={draft.currency} onChange={(e) => set({ currency: e.target.value })} aria-label={t("budgetDialog.currency")}>
        {currencies.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <select value={draft.dayId} onChange={(e) => set({ dayId: e.target.value })} aria-label={t("budgetDialog.expenseDay")}>
        <option value="">{t("budgetDialog.wholeTrip")}</option>
        {trip.days.map((d, i) => (
          <option key={d.id} value={d.id}>
            {tripDayTitle(trip, i, lang)}
          </option>
        ))}
      </select>
      <select value={draft.kind} onChange={(e) => set({ kind: e.target.value as ExpenseKind })} aria-label={t("budgetDialog.expenseKind")}>
        {EXPENSE_KINDS.map((k) => (
          <option key={k} value={k}>
            {EXPENSE_ICON[k]} {t(`expenseKind.${k}`)}
          </option>
        ))}
      </select>
      <input
        className="expense-note"
        value={draft.note}
        placeholder={t("budgetDialog.expenseNote")}
        aria-label={t("budgetDialog.expenseNote")}
        onChange={(e) => set({ note: e.target.value })}
      />
      {shared && (
        <div className="expense-who">
          <PaidBySelect travellers={travellers} main={mainPayerOf(trip)} value={draft.paidBy} onChange={(paidBy) => set({ paidBy })} />
          <div className="split-people" role="group" aria-label={t("split.forWhom")}>
            <button type="button" className={`btn small${draft.sharedBy.length ? "" : " on"}`} aria-pressed={!draft.sharedBy.length} onClick={() => set({ sharedBy: [] })}>
              {t("split.forAll")}
            </button>
            {travellers.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`btn small${draft.sharedBy.includes(p.id) ? " on" : ""}`}
                aria-pressed={draft.sharedBy.includes(p.id)}
                onClick={() => toggle(p.id)}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <button className="btn small primary" disabled={!ready}>
        {edited ? t("common.save") : ready ? t("budgetDialog.addAmount", { amount: formatMoney(ready.money.amount, ready.money.currency!, lang, true) }) : t("budgetDialog.addExpense")}
      </button>
    </form>
  );
}

export function PaidBySelect({
  travellers,
  main,
  value,
  onChange,
}: {
  travellers: Traveller[];
  /** Who paid when nobody is chosen. */
  main?: Traveller;
  value?: string;
  onChange: (id: string | undefined) => void;
}) {
  const t = useT();
  return (
    <select className="paid-by" value={value ?? ""} aria-label={t("split.paidBy")} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">{main ? t("split.byDefault", { name: main.name }) : t("split.nobody")}</option>
      {travellers.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

/** One expense: a new one, straight from the phone's "+", or `expenseId` to change or remove. */
export function ExpenseDialog({ trip, currency, day, expenseId, onClose }: { trip: Trip; currency: string; day?: number; expenseId?: string; onClose: () => void }) {
  const t = useT();
  const expense = expenseId ? trip.expenses?.[expenseId] : undefined;
  const remove = () => {
    const { trips, updateTrip } = useStore.getState();
    const { [expenseId!]: _removed, ...rest } = trips[trip.id]?.expenses ?? {};
    undoable(trip.id, t("undo.expenseRemoved"), () => updateTrip(trip.id, { expenses: rest }));
    onClose();
  };
  return (
    <Modal title={t(expense ? "budgetDialog.editExpense" : "budgetDialog.newExpense")} onClose={onClose}>
      <ExpenseForm trip={trip} currency={currency} day={day} expense={expense} autoFocus={!expense} onAdded={onClose} />
      {expense && (
        <button className="btn ghost danger" onClick={remove}>
          {t("common.remove")}
        </button>
      )}
    </Modal>
  );
}
