"use client";

import { useState } from "react";
import { askAboutDay } from "@/lib/journal";
import type { Trip } from "@/lib/types";
import { useT } from "@/lib/useLang";
import { Icon } from "./Icon";

const skippedKey = (tripId: string, dayId: string) => `tripdeck.journalSkipped.${tripId}.${dayId}`;

function wasSkipped(tripId: string, dayId: string): boolean {
  try {
    return localStorage.getItem(skippedKey(tripId, dayId)) !== null;
  } catch {
    return false;
  }
}

/** In the evening, on today: "How was the day?", until there is a note or a photo, or it was waved off. */
export function JournalPrompt({ trip, dayId, now, hasPhotos, onOpen }: { trip: Trip; dayId: string; now: Date; hasPhotos: boolean; onOpen: () => void }) {
  const t = useT();
  const [skipped, setSkipped] = useState(() => wasSkipped(trip.id, dayId));
  if (skipped || !askAboutDay(trip, dayId, now, hasPhotos)) return null;
  const skip = () => {
    setSkipped(true);
    try {
      localStorage.setItem(skippedKey(trip.id, dayId), "1");
    } catch {
      // Private storage unavailable: it stays away until the day is opened again.
    }
  };
  return (
    <div className="journal-prompt">
      <button className="journal-prompt-open" onClick={onOpen}>
        <Icon name="book" size={20} />
        <span>
          <strong>{t("journal.prompt")}</strong>
          <span className="muted small">{t("journal.promptHint")}</span>
        </span>
      </button>
      <button className="icon-btn" aria-label={t("journal.promptSkip")} title={t("journal.promptSkip")} onClick={skip}>
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}
