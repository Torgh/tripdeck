"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { postJSON } from "@/lib/api";
import { regionsOf, tripMonths, type MonthClimate } from "@/lib/climate";
import { PACK_GROUPS, packingByGroup, packingProgress, packingSuggestions, packLabel, suggestedItem, suggestionLabel, type SuggestionKey } from "@/lib/packing";
import { newId, useStore } from "@/lib/store";
import type { LatLng, PackGroup, PackItem, Trip } from "@/lib/types";
import { undoable } from "@/lib/undo";
import { useLang, useT } from "@/lib/useLang";
import { BaggageSummary, WeightButton, WeightFields } from "./Baggage";
import { Icon } from "./Icon";
import { Modal } from "./Modal";

/** The usual weather of the trip's months in its regions, for what to wear; nothing while it can't be had. */
function useTripClimate(trip: Trip): MonthClimate[] {
  const months = useMemo(() => tripMonths(trip), [trip]);
  const centers = JSON.stringify(months.length ? regionsOf(trip).map((r) => r.center) : []);
  const [climates, setClimates] = useState<MonthClimate[][]>([]);
  useEffect(() => {
    const points = JSON.parse(centers) as LatLng[];
    if (!points.length) return;
    const controller = new AbortController();
    postJSON<{ climates: MonthClimate[][] }>("/api/climate", { points }, controller.signal)
      .then((r) => setClimates(r.climates))
      .catch(() => undefined);
    return () => controller.abort();
  }, [centers]);
  return useMemo(() => climates.flatMap((c) => c.filter((m) => months.includes(m.month))), [climates, months]);
}

/** What to pack: ticked off on any device, with suggestions from the plan and the usual weather. */
export function PackingDialog({ trip, onEdit, onClose }: { trip: Trip; /** Opens a journey's card, where its limit is. */ onEdit?: (itemId: string) => void; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const updateTrip = useStore((s) => s.updateTrip);
  const climate = useTripClimate(trip);
  const suggestions = packingSuggestions(trip, climate);
  const { done, total } = packingProgress(trip);
  const [label, setLabel] = useState("");
  const [group, setGroup] = useState<PackGroup>("other");
  /** The thing whose weight is being typed in. */
  const [weighing, setWeighing] = useState<string>();

  const save = (items: PackItem[]) => updateTrip(trip.id, { packing: { ...trip.packing, ...Object.fromEntries(items.map((p) => [p.id, p])) } });
  const suggest = (keys: SuggestionKey[]) => save(keys.map((key) => suggestedItem(key, newId())));
  const remove = (item: PackItem) => {
    const { [item.id]: _removed, ...rest } = trip.packing ?? {};
    undoable(trip.id, t("undo.deleted", { title: packLabel(item, trip, lang) }), () => updateTrip(trip.id, { packing: rest }));
  };

  return (
    <Modal title={t("packing.title")} onClose={onClose}>
      {total > 0 && (
        <div className="pack-progress">
          <span className="small muted">{t("packing.progress", { done, total })}</span>
          <progress value={done} max={total} aria-hidden />
        </div>
      )}
      <BaggageSummary trip={trip} onEdit={onEdit} />
      {packingByGroup(trip).map(({ group: g, items }) => (
        <section key={g} className="pack-group">
          <h3>{t(`packing.groups.${g}`)}</h3>
          {items.map((item) => (
            <Fragment key={item.id}>
            <div className="pack-item">
              <label className={item.done ? "done" : undefined}>
                <input type="checkbox" checked={!!item.done} onChange={(e) => save([{ ...item, done: e.target.checked }])} />
                <span>
                  {packLabel(item, trip, lang)}
                  {item.diveDeck && <span className="small muted"> · {t("todoDialog.fromDiveDeck")}</span>}
                  {(item.cabin || (item.who && trip.travellers?.[item.who])) && (
                    <span className="small muted"> · {[item.who && trip.travellers?.[item.who]?.name, item.cabin && t("packing.cabinBag")].filter(Boolean).join(" · ")}</span>
                  )}
                </span>
              </label>
              <WeightButton item={item} name={packLabel(item, trip, lang)} open={weighing === item.id} onToggle={() => setWeighing(weighing === item.id ? undefined : item.id)} />
              {/* Gear from DiveDeck is taken off its set there; removed here it would only come back. */}
              {!item.diveDeck && (
                <button className="icon-btn" aria-label={t("packing.remove", { item: packLabel(item, trip, lang) })} onClick={() => remove(item)}>
                  <Icon name="close" size={14} />
                </button>
              )}
            </div>
            {weighing === item.id && <WeightFields trip={trip} item={item} onSave={(next) => save([next])} />}
            </Fragment>
          ))}
        </section>
      ))}
      <form
        className="pack-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!label.trim()) return;
          save([{ id: newId(), label: label.trim(), group }]);
          setLabel("");
        }}
      >
        <input value={label} maxLength={120} placeholder={t("packing.addPlaceholder")} aria-label={t("packing.addPlaceholder")} onChange={(e) => setLabel(e.target.value)} />
        <select value={group} aria-label={t("packing.group")} onChange={(e) => setGroup(e.target.value as PackGroup)}>
          {PACK_GROUPS.map((g) => (
            <option key={g} value={g}>
              {t(`packing.groups.${g}`)}
            </option>
          ))}
        </select>
        <button className="btn primary" disabled={!label.trim()}>
          {t("common.add")}
        </button>
      </form>
      {suggestions.length > 0 && (
        <section className="pack-suggest">
          <div className="row">
            <h3 className="grow">{t("packing.suggested")}</h3>
            <button className="btn small" onClick={() => suggest(suggestions)}>
              {t("packing.addAll")}
            </button>
          </div>
          <div className="row wrap">
            {suggestions.map((key) => (
              <button key={key} className="btn small" onClick={() => suggest([key])}>
                + {suggestionLabel(key, trip, lang)}
              </button>
            ))}
          </div>
        </section>
      )}
    </Modal>
  );
}
