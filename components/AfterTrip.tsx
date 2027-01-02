"use client";

import { useMemo } from "react";
import { useRates } from "@/lib/hooks";
import { LOCALE } from "@/lib/i18n";
import { journalDays } from "@/lib/journal";
import { formatMoney, foreignCurrencies, tripSpending, type Budget } from "@/lib/money";
import { travellersOf, tripSplit } from "@/lib/split";
import { tripSummary } from "@/lib/summary";
import type { DayTimeline } from "@/lib/timeline";
import type { Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { Icon, type IconName } from "./Icon";

/** The trip is over: what is worth doing now, instead of a plan that is no longer one. */
export function AfterTrip({
  trip,
  timelines,
  budget,
  hasPhotos,
  onJournal,
  onSettle,
  onSummary,
  onCopy,
}: {
  trip: Trip;
  timelines: DayTimeline[];
  budget?: Budget;
  /** Whether the journal has photos on a day; they are kept apart from the trip. */
  hasPhotos: (dayId: string) => boolean;
  onJournal: (day: number) => void;
  onSettle: () => void;
  onSummary: () => void;
  onCopy: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const s = useMemo(() => tripSummary(trip, timelines), [trip, timelines]);
  const rates = useRates(budget?.currency ?? "EUR", !!budget && foreignCurrencies(trip, budget.currency).length > 0);
  const spending = budget && tripSpending(trip, budget, rates);
  const split = budget && spending && tripSplit(trip, budget, spending);
  const { written, next } = journalDays(trip, hasPhotos);
  const km = Object.values(s.km).reduce((sum, n) => sum + n, 0);

  const numbers = [
    t("summary.days", { n: s.days }),
    s.dives > 0 && t("summary.dives", { n: s.dives }),
    km > 0 && `${km.toLocaleString(LOCALE[lang])} km`,
    spending && spending.spent > 0 && t("afterTrip.spent", { amount: formatMoney(spending.spent, spending.currency, lang) }),
  ].filter(Boolean);
  const settle = !split
    ? travellersOf(trip).length > 1
      ? undefined
      : t("afterTrip.settleWho")
    : split.transfers.length
      ? split.transfers.map((x) => t("split.owes", { from: x.from.name, to: x.to.name, amount: formatMoney(x.amount, budget.currency, lang) })).join(" · ")
      : split.unassigned > 0
        ? t("split.unassigned", { amount: formatMoney(split.unassigned, budget.currency, lang) })
        : t("afterTrip.settled");

  const row = (icon: IconName, label: string, detail: string | undefined, onOpen: () => void) => (
    <li>
      <button onClick={onOpen}>
        <Icon name={icon} size={20} />
        <span className="grow">
          <strong>{label}</strong>
          {detail && <span className="muted small">{detail}</span>}
        </span>
        <span aria-hidden>›</span>
      </button>
    </li>
  );

  return (
    <section className="after-trip" aria-label={t("afterTrip.title")}>
      <h2>{t("afterTrip.title")}</h2>
      <p className="muted small">{t("afterTrip.intro")}</p>
      <ul>
        {row("book", t("afterTrip.journal"), written < s.days ? t("afterTrip.journalDays", { n: written, days: s.days }) : t("afterTrip.journalDone"), () => onJournal(next))}
        {budget && row("wallet", t("afterTrip.settle"), settle, onSettle)}
        {row("list", t("summary.title"), numbers.join(" · "), onSummary)}
        {row("copy", t("trip.copyTrip"), t("trip.copyTripHint"), onCopy)}
      </ul>
    </section>
  );
}
