"use client";

import { useEffect, useRef, useState } from "react";
import { formatMoney, type Budget, type Spending } from "@/lib/money";
import { mainPayerOf, isTravellerUsed, travellerNamed, travellersOf, tripSplit, type Transfer } from "@/lib/split";
import { newId, useStore } from "@/lib/store";
import type { Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";

/** Who travels, what each paid and who gives back how much to whom. */
export function SplitSection({ trip, budget, spending, scrollTo }: { trip: Trip; budget: Budget; spending: Spending; scrollTo?: boolean }) {
  const t = useT();
  const lang = useLang();
  const updateTrip = useStore((s) => s.updateTrip);
  const [name, setName] = useState("");
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (scrollTo) section.current?.scrollIntoView({ block: "start" });
  }, [scrollTo]);
  const travellers = travellersOf(trip);
  const split = tripSplit(trip, budget, spending);
  const m = (n: number) => formatMoney(n, budget.currency, lang);

  const add = () => {
    if (!name.trim() || travellerNamed(trip, name)) return;
    const id = newId();
    updateTrip(trip.id, { travellers: { ...trip.travellers, [id]: { id, name: name.trim() } } });
    setName("");
  };
  const remove = (id: string) => {
    const { [id]: _removed, ...rest } = trip.travellers ?? {};
    updateTrip(trip.id, { travellers: rest });
  };
  const paidBack = ({ from, to, amount }: Transfer) => {
    const id = newId();
    const expense = {
      id,
      amount: `${amount.toFixed(2)} ${budget.currency}`,
      kind: "other" as const,
      createdAt: new Date().toISOString(),
      paidBy: from.id,
      sharedBy: [to.id],
      settlement: true,
    };
    updateTrip(trip.id, { expenses: { ...trip.expenses, [id]: expense } });
  };
  const undo = (id: string) => {
    const { [id]: _removed, ...rest } = trip.expenses ?? {};
    updateTrip(trip.id, { expenses: rest });
  };

  return (
    <section className="split" ref={section}>
      <h3>{t("split.title")}</h3>
      <div className="split-people">
        {travellers.map((p) => (
          <span key={p.id} className="split-person">
            {p.name}
            {!isTravellerUsed(trip, p.id) && (
              <button className="icon-btn" aria-label={t("split.remove", { name: p.name })} onClick={() => remove(p.id)}>
                ✕
              </button>
            )}
          </span>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input value={name} maxLength={40} placeholder={t("split.addPerson")} aria-label={t("split.addPerson")} onChange={(e) => setName(e.target.value)} />
          <button className="btn small" disabled={!name.trim()}>
            {t("common.add")}
          </button>
        </form>
      </div>
      {travellers.length > 1 && (
        <label className="main-payer">
          {t("split.mainPayer")}
          <select
            value={mainPayerOf(trip)?.id ?? ""}
            onChange={(e) => updateTrip(trip.id, { budget: { ...trip.budget, mainPayer: e.target.value || undefined } })}
          >
            <option value="">{t("split.noMainPayer")}</option>
            {travellers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <span className="muted small">{t("split.mainPayerHint")}</span>
        </label>
      )}
      {!split ? (
        <p className="muted small">{t("split.intro")}</p>
      ) : (
        <>
          <ul className="budget-list">
            {split.balances.map(({ traveller, paid, share, balance }) => (
              <li key={traveller.id}>
                <span className="grow">
                  {traveller.name}
                  <span className="muted small"> · {t("split.paidShare", { paid: m(paid), share: m(share) })}</span>
                </span>
                <span className="nowrap">{Math.abs(balance) < 0.005 ? t("split.even") : `${balance > 0 ? "+" : "−"}${m(Math.abs(balance))}`}</span>
              </li>
            ))}
          </ul>
          {split.transfers.length > 0 && (
            <ul className="todo-list">
              {split.transfers.map((x) => (
                <li key={`${x.from.id}-${x.to.id}`}>
                  <span className="grow">
                    💸 <strong>{t("split.owes", { from: x.from.name, to: x.to.name, amount: m(x.amount) })}</strong>
                  </span>
                  <button className="btn small" onClick={() => paidBack(x)}>
                    {t("split.paidBack")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {spending.settlements.length > 0 && (
            <ul className="todo-list">
              {spending.settlements.map(({ expense, money }) => (
                <li key={expense.id}>
                  <span className="grow muted small">
                    ✓{" "}
                    {t("split.settled", {
                      from: trip.travellers?.[expense.paidBy ?? ""]?.name ?? "?",
                      to: trip.travellers?.[expense.sharedBy?.[0] ?? ""]?.name ?? "?",
                      amount: formatMoney(money.amount, money.currency ?? budget.currency, lang),
                    })}
                  </span>
                  <button className="btn small ghost" onClick={() => undo(expense.id)}>
                    {t("undo.button")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {split.unassigned > 0 && <p className="muted small">{t("split.unassigned", { amount: m(split.unassigned) })}</p>}
        </>
      )}
    </section>
  );
}
