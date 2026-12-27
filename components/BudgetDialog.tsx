"use client";

import { useState } from "react";
import { useRates } from "@/lib/hooks";
import { formatMoney, limitUsed, RATE_CURRENCIES, tripSpending, type Budget, type BudgetLine, type Spending } from "@/lib/money";
import { useStore } from "@/lib/store";
import { tripDayTitle } from "@/lib/itinerary";
import { EXPENSE_ICON, ITEM_TYPE_ICON, itemIcon, type Expense, type ItemType, type Traveller, type Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { mainPayerOf, travellersOf } from "@/lib/split";
import { SplitSection } from "./SplitSection";
import { ExpenseForm, PaidBySelect } from "./ExpenseForm";
import { UndoToast } from "./UndoToast";
import { undoable } from "@/lib/undo";

/** What the trip costs: totals in one currency, paid and still to pay, per kind of card and per day. */
export function BudgetDialog({
  trip,
  budget,
  atSplit,
  openSettings,
  onEdit,
  onClose,
}: {
  trip: Trip;
  budget: Budget;
  /** Open it at who owes whom. */
  atSplit?: boolean;
  /** With the currency and the limit in view: where they are what one came for. */
  openSettings?: boolean;
  onEdit: (itemId: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const updateTrip = useStore((s) => s.updateTrip);
  const updateItem = useStore((s) => s.updateItem);
  // For converting the limit when the currency changes, even on a trip priced in one currency.
  const rates = useRates(budget.currency, true);
  const m = (n: number) => formatMoney(n, budget.currency, lang);
  const day = (i: number) => tripDayTitle(trip, i, lang);
  const { limit, total } = budget;
  const used = limitUsed(budget);
  /** No prices on the cards, only what was spent on the way: that is the total then. */
  const onlySpent = total === 0 && budget.expenses > 0;
  const spending = tripSpending(trip, budget, rates);
  const travellers = travellersOf(trip);
  const byType = (Object.entries(budget.byType) as [ItemType, number][]).sort((a, b) => b[1] - a[1]);

  const setPaid = (line: BudgetLine, paid: boolean) =>
    updateItem(trip.id, line.item.id, { booking: { ...line.item.booking, paid: paid || undefined } });

  return (
    <Modal title={t("budgetDialog.title")} onClose={onClose} note={<UndoToast tripId={trip.id} inDialog />}>
      <div className="budget">
        <div className="budget-total">
          <div className="budget-amount">{m(used)}</div>
          {budget.expenses > 0 && !onlySpent && <div className="muted small">{t("budgetDialog.plusExpenses", { bookings: m(total), amount: m(budget.expenses) })}</div>}
          <div className="muted small">
            {onlySpent ? t("budgetDialog.onlySpent") : t("budgetDialog.paidToPay", { paid: m(budget.paid), toPay: m(total - budget.paid) })}
          </div>
          {limit ? (
            <>
              <div className={`budget-bar${used > limit ? " over" : ""}`}>
                <div style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
              </div>
              <div className="small" style={{ color: used > limit ? "var(--warn)" : undefined }}>
                {used <= limit
                  ? t("budgetDialog.left", { amount: m(limit - used), limit: m(limit) })
                  : t("budgetDialog.over", { amount: m(used - limit), limit: m(limit) })}
              </div>
            </>
          ) : null}
        </div>

        <details className="budget-settings" open={openSettings}>
          <summary>
            <Icon name="chevron" size={14} />
            {t("budgetDialog.settings")}
            <span className="muted">
              {" "}
              · {budget.currency} · {limit ? m(limit) : t("budgetDialog.noLimit")}
            </span>
          </summary>
          <div className="grid2">
            <label>
              {t("budgetDialog.currency")}
              <select
                value={budget.currency}
                onChange={(e) => {
                  // The limit keeps its value: €1,500 becomes zł 6,390, not zł 1,500.
                  const currency = e.target.value;
                  const rate = rates?.rates[currency];
                  const converted = limit && rate ? Math.round(limit * rate) : limit;
                  updateTrip(trip.id, { budget: { ...trip.budget, currency, limit: converted } });
                }}
              >
                {RATE_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("budgetDialog.limit")}
              <input
                type="number"
                min={0}
                step="any"
                value={limit ?? ""}
                placeholder={t("budgetDialog.noLimit")}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  updateTrip(trip.id, { budget: { ...trip.budget, currency: budget.currency, limit: n > 0 ? n : undefined } });
                }}
              />
            </label>
          </div>
        </details>

        {budget.unconverted.length > 0 && (
          <p className="issue warn">{t("budgetDialog.noRate", { currencies: budget.unconverted.join(", ") })}</p>
        )}
        {budget.noCurrency.length > 0 && (
          <p className="issue warn">
            {t("budgetDialog.noCurrency", { n: budget.noCurrency.length })}{" "}
            {budget.noCurrency.map(({ item, text }, i) => (
              <span key={`${item.id}-${i}`}>
                {i > 0 && ", "}
                <button className="linklike" onClick={() => onEdit(item.id)}>
                  {item.title} ({text})
                </button>
              </span>
            ))}
            {t("budgetDialog.writeIt")}
          </p>
        )}

        {budget.lines.length === 0 ? (
          <p className="muted">{t("budgetDialog.noPrices")}</p>
        ) : (
          <div className="grid2 budget-breakdown">
            <section>
              <h3>{t("budgetDialog.byKind")}</h3>
              <ul className="budget-list">
                {byType.map(([type, amount]) => (
                  <li key={type}>
                    <span className="grow">
                      {ITEM_TYPE_ICON[type]} {t(`itemType.${type}`)}
                    </span>
                    {m(amount)}
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h3 title={t("budgetDialog.byDayHint")}>{t("budgetDialog.byDay")}</h3>
              <ul className="budget-list">
                {budget.tripWide > 0 && (
                  <li>
                    <span className="grow">{t("budgetDialog.tripWide")}</span>
                    {m(budget.tripWide)}
                  </li>
                )}
                {budget.byDay.map((amount, i) =>
                  amount > 0 ? (
                    <li key={trip.days[i].id}>
                      <span className="grow">{day(i)}</span>
                      {m(amount)}
                    </li>
                  ) : null,
                )}
              </ul>
            </section>
          </div>
        )}

        {budget.cash.length > 0 && (
          <section>
            <h3>{t("budgetDialog.cash")}</h3>
            <ul className="budget-list">
              {budget.cash.map((need) => (
                <li key={need.currency}>
                  <span className="grow">
                    <strong>{formatMoney(need.amount, need.currency, lang)}</strong>
                    <span className="muted small">
                      {" · "}
                      {need.byDay.map((d) => `${day(d.dayIndex)}: ${formatMoney(d.amount, need.currency, lang)}`).join(" · ")}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="muted small">{t("budgetDialog.cashHint")}</p>
          </section>
        )}

        <ExpensesSection trip={trip} spending={spending} />

        <SplitSection trip={trip} budget={budget} spending={spending} scrollTo={atSplit} />

        {budget.lines.length > 0 && (
          <section>
            <h3>{t("budgetDialog.prices")}</h3>
            <ul className="todo-list">
              {budget.lines.map((line) => (
                <PriceRow
                  key={`${line.item.id}${line.onSite ? "-site" : ""}`}
                  line={line}
                  where={day(line.dayIndex!)}
                  currency={budget.currency}
                  onPaid={line.onSite ? undefined : (paid) => setPaid(line, paid)}
                  travellers={travellers}
                  main={mainPayerOf(trip)}
                  onPaidBy={(paidBy) => updateItem(trip.id, line.item.id, { booking: { ...line.item.booking, paidBy } })}
                  onEdit={() => onEdit(line.item.id)}
                />
              ))}
            </ul>
          </section>
        )}

        {budget.ideas.length > 0 && (
          <section>
            <h3>{t("budgetDialog.inIdeas")}</h3>
            <ul className="todo-list">
              {budget.ideas.map((line) => (
                <PriceRow
                  key={`${line.item.id}${line.onSite ? "-site" : ""}`}
                  line={line}
                  where={t("common.ideas")}
                  currency={budget.currency}
                  onEdit={() => onEdit(line.item.id)}
                />
              ))}
            </ul>
          </section>
        )}

        <p className="muted small">
          {t("budgetDialog.startDay")}
          {budget.ratesDate && t("budgetDialog.ecb", { date: budget.ratesDate })}
        </p>
      </div>
    </Modal>
  );
}

/** Money spent during the trip beyond the bookings, and how it compares with the plan. */
function ExpensesSection({ trip, spending }: { trip: Trip; spending: Spending }) {
  const t = useT();
  const lang = useLang();
  const updateTrip = useStore((s) => s.updateTrip);
  /** The expense in the form above the list. */
  const [editing, setEditing] = useState<string>();
  /** The form for a new one stays open after adding: receipts come several at a time. */
  const [adding, setAdding] = useState(false);
  const nameOf = (id: string) => trip.travellers?.[id]?.name;
  const m = (n: number) => formatMoney(n, spending.currency, lang);
  const dayIndex = new Map(trip.days.map((d, i) => [d.id, i]));

  /** What an expense is called: its note, else its kind. */
  const titleOf = (e: Expense) => e.note || t(`expenseKind.${e.kind}`);
  const remove = (expense: Expense) => {
    const { id } = expense;
    const { [id]: _removed, ...rest } = trip.expenses ?? {};
    if (editing === id) setEditing(undefined);
    undoable(trip.id, t("undo.deleted", { title: titleOf(expense) }), () => updateTrip(trip.id, { expenses: rest }));
  };

  return (
    <section>
      <h3>{t("budgetDialog.expenses")}</h3>
      <p className="small">
        {t(spending.planned > 0 ? "budgetDialog.spentOf" : "budgetDialog.spent", { spent: m(spending.spent), planned: m(spending.planned) })}
        <span className="muted"> · {t("budgetDialog.spentParts", { paid: m(spending.spent - spending.expenses), expenses: m(spending.expenses) })}</span>
      </p>
      {spending.unconverted.length > 0 && (
        <p className="issue warn">{t("budgetDialog.noRate", { currencies: spending.unconverted.join(", ") })}</p>
      )}
      {spending.noCurrency.length > 0 && (
        <p className="issue warn">
          {t("budgetDialog.expenseNoCurrency", { items: spending.noCurrency.map((e) => e.amount).join(", ") })}
        </p>
      )}
      {editing || adding ? (
        <>
          <ExpenseForm
            key={editing ?? "new"}
            trip={trip}
            currency={spending.currency}
            expense={editing ? trip.expenses?.[editing] : undefined}
            autoFocus
            onAdded={() => setEditing(undefined)}
          />
          {!editing && (
            <button className="btn small" onClick={() => setAdding(false)}>
              {t("common.close")}
            </button>
          )}
        </>
      ) : (
        <button className="btn" onClick={() => setAdding(true)}>
          <Icon name="plus" size={15} />
          {t("budgetDialog.newExpense")}
        </button>
      )}
      {spending.lines.length > 0 && (
        <ul className="todo-list">
          {spending.lines.map(({ expense, money: amount, converted, dayIndex: d }) => (
            <li key={expense.id}>
              <span className="grow">
                {EXPENSE_ICON[expense.kind]} <strong>{amount.currency ? formatMoney(amount.amount, amount.currency, lang, true) : expense.amount}</strong>
                {amount.currency && amount.currency !== spending.currency && converted !== undefined && (
                  <span className="muted"> ≈ {m(converted)}</span>
                )}
                {expense.note && <> · {expense.note}</>}
                {expense.paidBy && nameOf(expense.paidBy) && <span className="muted"> · {t("split.by", { name: nameOf(expense.paidBy)! })}</span>}
                {!!expense.sharedBy?.length && (
                  <span className="muted"> · {t("split.forSome", { names: expense.sharedBy.map(nameOf).filter(Boolean).join(", ") })}</span>
                )}
                <span className="muted">
                  {" · "}
                  {d !== undefined ? tripDayTitle(trip, d, lang) : t(expense.dayId && !dayIndex.has(expense.dayId) ? "budgetDialog.removedDay" : "budgetDialog.wholeTrip")}
                </span>
              </span>
              <button className="btn small" aria-pressed={editing === expense.id} onClick={() => setEditing(editing === expense.id ? undefined : expense.id)}>
                {t(editing === expense.id ? "common.cancel" : "common.edit")}
              </button>
              <button
                className="icon-btn danger"
                aria-label={`${t("common.remove")}: ${titleOf(expense)}`}
                title={t("common.remove")}
                onClick={() => remove(expense)}
              >
                <Icon name="trash" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PriceRow({
  line,
  where,
  currency,
  onPaid,
  travellers = [],
  main,
  onPaidBy,
  onEdit,
}: {
  line: BudgetLine;
  where: string;
  currency: string;
  onPaid?: (paid: boolean) => void;
  travellers?: Traveller[];
  main?: Traveller;
  onPaidBy?: (id: string | undefined) => void;
  onEdit: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const { item, price, converted } = line;
  return (
    <li>
      <span className="grow">
        {itemIcon(item)} <strong>{item.title}</strong>
        <span className="muted"> · {where}</span>
        <br />
        {price.currency ? formatMoney(price.amount, price.currency, lang, true) : item.booking?.price}
        {line.onSite && (
          <span className="badge" style={{ marginLeft: 6 }}>
            {line.cash ? `${t("budgetDialog.onSiteCash")}` : t("budgetDialog.onSite")}
          </span>
        )}
        {price.currency && price.currency !== currency && (
          <span className="muted"> · {converted === undefined ? t("budgetDialog.noRateYet") : `≈ ${formatMoney(converted, currency, lang)}`}</span>
        )}
      </span>
      {line.paid && onPaidBy && travellers.length > 1 && (
        <PaidBySelect travellers={travellers} main={main} value={item.booking?.paidBy} onChange={onPaidBy} />
      )}
      {onPaid && (
        <label className="row small" style={{ gap: 4 }}>
          <input type="checkbox" style={{ width: "auto" }} checked={line.paid} onChange={(e) => onPaid(e.target.checked)} />
          {t("budgetDialog.paid")}
        </label>
      )}
      <button className="btn small" onClick={onEdit}>
        {t("common.edit")}
      </button>
    </li>
  );
}
