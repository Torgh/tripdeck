"use client";

import { useMemo } from "react";
import { diveCost } from "@/lib/diveDeck";
import { useRates } from "@/lib/hooks";
import { LOCALE } from "@/lib/i18n";
import { formatMoney, tripSpending, type Budget } from "@/lib/money";
import { tripSummary, WAY_ICON } from "@/lib/summary";
import type { DayTimeline } from "@/lib/timeline";
import { EXPENSE_ICON, type ExpenseKind, type Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { Modal } from "./Modal";

/** The trip in numbers: how long, how far, where, what was done and what it cost against the plan. */
export function SummaryDialog({
  trip,
  timelines,
  budget,
  onClose,
}: {
  trip: Trip;
  timelines: DayTimeline[];
  budget?: Budget;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const s = useMemo(() => tripSummary(trip, timelines), [trip, timelines]);
  const rates = useRates(budget?.currency ?? "EUR", !!budget && Object.keys(trip.expenses ?? {}).length > 0);
  const spending = budget && tripSpending(trip, budget, rates);
  const cost = diveCost(trip);
  const km = (n: number) => `${n.toLocaleString(LOCALE[lang])} km`;
  const ways = (Object.keys(WAY_ICON) as (keyof typeof WAY_ICON)[]).map((way) => [WAY_ICON[way], s.km[way]] as const).filter(([, n]) => n > 0);
  const total = ways.reduce((sum, [, n]) => sum + n, 0);

  const tiles: [string, string, string?][] = [
    ["📅", t("summary.days", { n: s.days }), s.nights ? `${t("summary.nights", { n: s.nights })} · ${t("summary.stays", { n: s.stays })}` : undefined],
    ...(s.places ? [["📍", t("summary.places", { n: s.places })] as [string, string]] : []),
    ...(s.dives ? [["🤿", t("summary.dives", { n: s.dives }), t("summary.diveDays", { n: s.diveDays })] as [string, string, string]] : []),
    ...(s.logged
      ? [["🌊", `${Math.floor(s.logged.minutes / 60)} h ${s.logged.minutes % 60} min`, [t("summary.logged", { n: s.logged.dives }), t("summary.deepest", { m: Math.round(s.logged.deepestM) }), cost && t("summary.perDive", { amount: formatMoney(cost.amount / s.logged.dives, cost.currency, lang) })].filter(Boolean).join(" · ")] as [string, string, string]]
      : []),
    ...(s.logged?.life.length ? [["🐠", t("summary.species", { n: s.logged.life.length }), s.logged.life.join(", ")] as [string, string, string]] : []),
    ...(total
      ? [["🧭", km(total), `${ways.map(([icon, n]) => `${icon} ${km(n)}`).join(" · ")}${s.estimated ? ` · ${t("summary.estimated")}` : ""}`] as [
          string,
          string,
          string,
        ]]
      : []),
    ...(s.flights || s.ferries || s.trains
      ? [["🎫", [s.flights && t("summary.flights", { n: s.flights }), s.ferries && t("summary.ferries", { n: s.ferries }), s.trains && t("summary.trains", { n: s.trains })].filter(Boolean).join(" · ")] as [string, string]]
      : []),
    ...(s.countries.length ? [["🌍", s.countries.join(", ")] as [string, string]] : []),
    // Only a height worth mentioning: a hill, a pass, a mountain.
    ...(s.highest && s.highest.m >= 500 ? [["⛰️", `${s.highest.m.toLocaleString(LOCALE[lang])} m`, s.highest.title] as [string, string, string]] : []),
  ];

  return (
    <Modal title={t("summary.title")} onClose={onClose}>
      <div className="summary-tiles">
        {tiles.map(([icon, value, sub], i) => (
          <div key={i} className="summary-tile">
            <span className="summary-icon" aria-hidden>
              {icon}
            </span>
            <div>
              <strong>{value}</strong>
              {sub && <div className="muted small">{sub}</div>}
            </div>
          </div>
        ))}
      </div>
      {spending && (spending.planned > 0 || spending.spent > 0) && (
        <section>
          <h3>{t("summary.money")}</h3>
          <p>
            {t(spending.planned > 0 ? "budgetDialog.spentOf" : "budgetDialog.spent", {
              spent: formatMoney(spending.spent, spending.currency, lang),
              planned: formatMoney(spending.planned, spending.currency, lang),
            })}
          </p>
          {spending.expenses > 0 && (
            <p className="muted small">
              {(Object.entries(spending.byKind) as [ExpenseKind, number][])
                .sort((a, b) => b[1] - a[1])
                .map(([kind, n]) => `${EXPENSE_ICON[kind]} ${t(`expenseKind.${kind}`)} ${formatMoney(n, spending.currency, lang)}`)
                .join(" · ")}
            </p>
          )}
        </section>
      )}
    </Modal>
  );
}
