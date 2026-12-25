"use client";

import { useState } from "react";
import { findCards } from "@/lib/findCards";
import { tripDayTitle } from "@/lib/itinerary";
import { itemIcon, type Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { Modal } from "./Modal";

/** Looks for a card by its name, place, notes or booking number, and shows it in the plan. */
export function FindDialog({ trip, onReveal, onClose }: { trip: Trip; onReveal: (itemId: string) => void; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const [query, setQuery] = useState("");
  const found = findCards(trip, query);
  return (
    <Modal title={t("trip.find")} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (found.length) onReveal(found[0].item.id);
        }}
      >
        <input
          type="search"
          autoFocus
          autoComplete="off"
          enterKeyHint="search"
          value={query}
          placeholder={t("trip.findPlaceholder")}
          aria-label={t("trip.find")}
          onChange={(e) => setQuery(e.target.value)}
        />
      </form>
      {!!query.trim() && !found.length && <p className="muted">{t("trip.findNone")}</p>}
      {found.length > 0 && (
        <div className="results find-results">
          {found.map(({ item, dayIndex }) => (
            <button type="button" key={item.id} className="result" onClick={() => onReveal(item.id)}>
              <strong>
                {itemIcon(item)} {item.title}
              </strong>
              <div className="small muted">
                {[dayIndex < 0 ? t("common.ideas") : tripDayTitle(trip, dayIndex, lang), item.location?.address].filter(Boolean).join(" · ")}
              </div>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
