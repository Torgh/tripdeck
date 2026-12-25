import { Icon } from "@/components/Icon";
import { useRates } from "@/lib/hooks";
import { foreignCurrencies, formatMoney, limitUsed, tripSpending, type Budget, type BudgetLine } from "@/lib/money";
import { tripDayTitle } from "@/lib/itinerary";
import { EXPENSE_ICON, ITEM_TYPE_ICON, itemIcon, type ItemType, type Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { tripSplit } from "@/lib/split";

/** What the trip costs: totals, paid and still to pay, per day and per kind. */
export function BudgetView({
  trip,
  budget,
  onDay,
  onEdit,
  onExpense,
  onEditExpense,
}: {
  trip: Trip;
  budget: Budget;
  onDay: (dayIndex: number) => void;
  onEdit: () => void;
  onExpense: () => void;
  onEditExpense: (expenseId: string) => void;
}) {
  const t = useT();
  const lang = useLang();
  const m = (n: number) => formatMoney(n, budget.currency, lang);
  const { limit, total } = budget;
  const used = limitUsed(budget);
  /** No prices on the cards, only what was spent on the way: that is the total then. */
  const onlySpent = total === 0 && budget.expenses > 0;
  const rates = useRates(budget.currency, foreignCurrencies(trip, budget.currency).length > 0);
  const spending = tripSpending(trip, budget, rates);
  const split = tripSplit(trip, budget, spending);
  const byType = (Object.entries(budget.byType) as [ItemType, number][]).sort((a, b) => b[1] - a[1]);
  const toPay = budget.lines.filter((l) => !l.paid);

  return (
    <>
      <div className="day-head">
        <h2>{t("phone.budget")}</h2>
        <span className="muted small">{t("phoneBudget.inCurrency", { currency: budget.currency })}</span>
      </div>

      <section className="budget-total">
        <div className="budget-amount">{m(onlySpent ? budget.expenses : total)}</div>
        <div className="muted small">
          {onlySpent ? t("budgetDialog.onlySpent") : t("budgetDialog.paidToPay", { paid: m(budget.paid), toPay: m(total - budget.paid) })}
        </div>
        {budget.expenses > 0 && !onlySpent && <div className="muted small">{t("budgetDialog.plusExpenses", { amount: m(budget.expenses) })}</div>}
        {limit ? (
          <>
            <div className={`budget-bar${used > limit ? " over" : ""}`}>
              <div style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
            </div>
            <div className={`small${used > limit ? " warn-text" : ""}`}>
              {used <= limit
                ? t("budgetDialog.left", { amount: m(limit - used), limit: m(limit) })
                : t("budgetDialog.over", { amount: m(used - limit), limit: m(limit) })}
            </div>
          </>
        ) : null}
        <button className="btn primary" onClick={onExpense}>
          <Icon name="plus" />
          {t("budgetDialog.newExpense")}
        </button>
        <button className="btn" onClick={onEdit}>
          <Icon name="edit" />
          {t("phone.editBudget")}
        </button>
      </section>

      {spending.lines.length > 0 && (
        <section>
          <h3 className="budget-heading">{t("budgetDialog.expenses")}</h3>
          <ul className="budget-list">
            {/* The latest first: what one has just added, or wants to check. */}
            {[...spending.lines].reverse().map(({ expense, money, converted, dayIndex }) => (
              <li key={expense.id}>
                <button onClick={() => onEditExpense(expense.id)}>
                  <span className="grow">
                    {EXPENSE_ICON[expense.kind]} {expense.note || t(`expenseKind.${expense.kind}`)}
                    {dayIndex !== undefined && <span className="muted small">{t("phoneBudget.day", { day: dayIndex + 1 })}</span>}
                  </span>
                  <span className="budget-price">
                    {money.currency ? formatMoney(money.amount, money.currency, lang, true) : expense.amount}
                    {money.currency && money.currency !== budget.currency && (
                      <span className="muted small">{converted === undefined ? t("phoneBudget.noRate2") : `≈ ${m(converted)}`}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {split && (split.transfers.length > 0 || split.unassigned > 0) && (
        <section>
          <h3 className="budget-heading">{t("split.title")}</h3>
          <ul className="budget-list">
            {split.transfers.map((x) => (
              <li key={`${x.from.id}-${x.to.id}`}>
                <button onClick={onEdit}>
                  <span className="grow">
                    {x.from.name} → {x.to.name}
                  </span>
                  <span>{formatMoney(x.amount, budget.currency, lang, true)}</span>
                </button>
              </li>
            ))}
          </ul>
          {split.unassigned > 0 && <p className="muted small">{t("split.unassigned", { amount: m(split.unassigned) })}</p>}
        </section>
      )}

      {budget.cash.length > 0 && (
        <section>
          <h3 className="budget-heading">{t("budgetDialog.cash")}</h3>
          <ul className="budget-list">
            {budget.cash.map((need) => (
              <li key={need.currency}>
                <span className="grow">
                  {formatMoney(need.amount, need.currency, lang)}
                  <span className="muted small">
                    {need.byDay
                      // phoneBudget.day starts with its own " · ".
                      .map((d) => `${t("phoneBudget.day", { day: d.dayIndex + 1 })}: ${formatMoney(d.amount, need.currency, lang)}`)
                      .join("")}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {budget.unconverted.length > 0 && (
        <div className="issue warn"><Icon name="warn" size={14} /> {t("phoneBudget.noRate", { currencies: budget.unconverted.join(", ") })}</div>
      )}
      {budget.noCurrency.length > 0 && (
        <div className="issue warn">
          <Icon name="warn" size={14} />{" "}
          {t("phoneBudget.noCurrency", {
            items: budget.noCurrency.map(({ item, text }) => `${item.title} (${text})`).join(", "),
          })}
        </div>
      )}

      {budget.lines.length === 0 ? (
        <p className="empty muted">{t("phoneBudget.noPrices")}</p>
      ) : (
        <>
          {toPay.length > 0 && (
            <>
              <h3 className="budget-heading">{t("phoneBudget.toPay")}</h3>
              <ul className="budget-list">
                {toPay.map((line) => (
                  <PriceRow key={`${line.item.id}${line.onSite ? "-site" : ""}`} line={line} currency={budget.currency} onTap={() => onDay(line.dayIndex!)} />
                ))}
              </ul>
            </>
          )}

          <h3 className="budget-heading">{t("budgetDialog.byDay")}</h3>
          <p className="muted small">{t("budgetDialog.byDayHint")}</p>
          <ul className="budget-list">
            {budget.tripWide > 0 && (
              <li>
                <div>
                  <span className="grow">{t("budgetDialog.tripWide")}</span>
                  <span>{m(budget.tripWide)}</span>
                </div>
              </li>
            )}
            {budget.byDay.map((amount, i) =>
              amount > 0 ? (
                <li key={trip.days[i].id}>
                  <button onClick={() => onDay(i)}>
                    <span className="grow">
                      {tripDayTitle(trip, i, lang)}
                    </span>
                    <span>{m(amount)}</span>
                  </button>
                </li>
              ) : null,
            )}
          </ul>

          <h3 className="budget-heading">{t("budgetDialog.byKind")}</h3>
          <ul className="budget-list">
            {byType.map(([type, amount]) => (
              <li key={type}>
                <div>
                  <span className="grow">
                    {ITEM_TYPE_ICON[type]} {t(`itemType.${type}`)}
                  </span>
                  <span>{m(amount)}</span>
                </div>
              </li>
            ))}
          </ul>

          {budget.lines.length > toPay.length && (
            <>
              <h3 className="budget-heading">{t("budgetDialog.paid")}</h3>
              <ul className="budget-list">
                {budget.lines
                  .filter((l) => l.paid)
                  .map((line) => (
                    <PriceRow key={`${line.item.id}${line.onSite ? "-site" : ""}`} line={line} currency={budget.currency} onTap={() => onDay(line.dayIndex!)} />
                  ))}
              </ul>
            </>
          )}
        </>
      )}

      <p className="muted small budget-note">
        {t("phoneBudget.note")}
        {budget.ratesDate && t("budgetDialog.ecb", { date: budget.ratesDate })}
      </p>
    </>
  );
}

function PriceRow({ line, currency, onTap }: { line: BudgetLine; currency: string; onTap: () => void }) {
  const t = useT();
  const lang = useLang();
  const { item, price, converted } = line;
  const foreign = price.currency && price.currency !== currency;
  return (
    <li>
      <button onClick={onTap}>
        <span className="grow">
          {itemIcon(item)} {item.title}
          <span className="muted small">
            {t("phoneBudget.day", { day: line.dayIndex! + 1 })}
            {line.onSite && ` · ${line.cash ? `${t("budgetDialog.onSiteCash")}` : t("budgetDialog.onSite")}`}
          </span>
        </span>
        <span className="budget-price">
          {price.currency ? formatMoney(price.amount, price.currency, lang, true) : item.booking?.price}
          {foreign && (
            <span className="muted small">{converted === undefined ? t("phoneBudget.noRate2") : `≈ ${formatMoney(converted, currency, lang)}`}</span>
          )}
        </span>
      </button>
    </li>
  );
}
