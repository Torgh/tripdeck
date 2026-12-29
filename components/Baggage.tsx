"use client";

import { useState } from "react";
import { bagLoads, baggageChecks, baggageLimits, isWeighed, parseKg, unassigned, type BagCheck } from "@/lib/baggage";
import { travellersOf } from "@/lib/split";
import { formatDecimal } from "@/lib/time";
import { itemIcon, type PackItem, type Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { Icon } from "./Icon";

/** The bags' weights against the limit of every flight and boat; nothing until a thing or a journey has kilos. */
export function BaggageSummary({ trip, onEdit }: { trip: Trip; onEdit?: (itemId: string) => void }) {
  const t = useT();
  const lang = useLang();
  const limits = baggageLimits(trip);
  const weighed = isWeighed(trip);
  if (!weighed && !limits.length) return null;
  const kg = (g: number) => formatDecimal(Math.round(g / 100) / 10, lang);
  const checks = baggageChecks(trip);
  const loose = unassigned(trip).length;
  const named = (who: string | undefined) => (who ? trip.travellers?.[who]?.name : travellersOf(trip).length > 1 ? t("packing.together") : undefined);
  const key = (c: Pick<BagCheck, "bag" | "who">) => `${c.bag}:${c.who ?? ""}`;
  return (
    <section className="bags">
      <h3>{t("packing.bags")}</h3>
      {weighed &&
        bagLoads(trip)
          .filter((load) => load.g || checks.some((c) => key(c) === key(load)))
          .map((load) => (
            <div key={key(load)} className="bag">
              <div>
                <strong>{t(load.bag === "hold" ? "packing.hold" : "packing.cabinBag")}</strong>
                {named(load.who) && <span className="muted"> · {named(load.who)}</span>}: {t("packing.kg", { n: kg(load.g) })}
                {load.unweighed > 0 && <span className="small muted"> · {t("packing.unweighed", { n: load.unweighed })}</span>}
              </div>
              {checks
                .filter((c) => key(c) === key(load))
                .map((c) => (
                  <button key={c.item.id} type="button" className={`bag-check${c.overG ? " over" : ""}`} disabled={!onEdit} onClick={() => onEdit?.(c.item.id)}>
                    <Icon name={c.overG ? "warn" : "check"} size={14} /> {itemIcon(c.item)} {c.item.title}: {t("packing.of", { load: kg(c.g), limit: kg(c.limitG) })}
                    {c.overG > 0 && <strong> · {t("packing.over", { n: kg(c.overG) })}</strong>}
                  </button>
                ))}
            </div>
          ))}
      {!weighed &&
        limits.map(({ item }) => (
          <div key={item.id} className="small">
            {itemIcon(item)} {item.title}:{" "}
            {[
              item.transport?.bagKg && `${t("packing.hold")} ${t("packing.kg", { n: formatDecimal(item.transport.bagKg, lang) })}`,
              item.transport?.cabinKg && `${t("packing.cabinBag")} ${t("packing.kg", { n: formatDecimal(item.transport.cabinKg, lang) })}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        ))}
      {loose > 0 && <div className="small muted">{t("packing.unassigned", { n: loose })}</div>}
      {!limits.length && <div className="small muted">{t("packing.noLimits")}</div>}
    </section>
  );
}

/** A thing's weight as a small button, and the fields behind it. */
export function WeightButton({ item, name, open, onToggle }: { item: PackItem; name: string; open: boolean; onToggle: () => void }) {
  const t = useT();
  const lang = useLang();
  return (
    <button type="button" className={`pack-weight${item.weightG ? "" : " none"}`} aria-expanded={open} aria-label={t("packing.weightOf", { item: name })} onClick={onToggle}>
      {item.weightG ? t("packing.kg", { n: formatDecimal(item.weightG / 1000, lang) }) : t("packing.weight")}
    </button>
  );
}

export function WeightFields({ trip, item, onSave }: { trip: Trip; item: PackItem; onSave: (item: PackItem) => void }) {
  const t = useT();
  const lang = useLang();
  const [text, setText] = useState(item.weightG ? formatDecimal(item.weightG / 1000, lang) : "");
  const people = travellersOf(trip);
  return (
    <div className="pack-fields">
      <label>
        {t("packing.weightKg")}
        <input
          inputMode="decimal"
          autoFocus
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const weightG = parseKg(e.target.value);
            if (weightG || !e.target.value.trim()) onSave({ ...item, weightG });
          }}
        />
      </label>
      {people.length > 1 && (
        <label>
          {t("packing.whose")}
          <select value={item.who ?? ""} onChange={(e) => onSave({ ...item, who: e.target.value || undefined })}>
            <option value="">{t("packing.nobody")}</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={!!item.cabin} onChange={(e) => onSave({ ...item, cabin: e.target.checked || undefined })} />
        {t("packing.cabin")}
      </label>
    </div>
  );
}
