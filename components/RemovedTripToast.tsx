"use client";

import { useEffect } from "react";
import { UNDO_REMOVAL_MS, useStore } from "@/lib/store";
import { useT } from "@/lib/useLang";

/** "Deleted "Malta" · Undo" on the list of trips: until it goes, the trip and its vouchers are still stored. */
export function RemovedTripToast() {
  const t = useT();
  const last = useStore((s) => Object.values(s.removed).sort((a, b) => b.at - a.at)[0]);
  const restoreTrip = useStore((s) => s.restoreTrip);
  const finishRemovals = useStore((s) => s.finishRemovals);

  useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => finishRemovals(), Math.max(0, last.at + UNDO_REMOVAL_MS - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [last, finishRemovals]);

  if (!last) return null;
  return (
    <div className="undo-toast" role="status">
      <span className="grow">{t("undo.deleted", { title: last.trip.name })}</span>
      <button className="undo-btn" onClick={() => restoreTrip(last.trip.id)}>
        {t("undo.button")}
      </button>
    </div>
  );
}
