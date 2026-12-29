"use client";

import { Icon } from "@/components/Icon";
import { useEffect, useRef, useState } from "react";
import { download, fileBase } from "@/lib/download";
import { divesLine, journalHtml, withJournalNote } from "@/lib/journal";
import { defaultDayIndex, tripDayTitle } from "@/lib/itinerary";
import { shrinkPhoto } from "@/lib/photo";
import { useStore } from "@/lib/store";
import type { Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { Modal, Spinner } from "./Modal";

export interface JournalPhoto {
  id: string;
  name: string;
  url: string;
}

/** Where the photos are: the PC keeps them with the vouchers, the phone in its own storage. */
export interface JournalPhotos {
  of: (dayId: string) => JournalPhoto[];
  add: (dayId: string, files: File[]) => Promise<void>;
  remove: (dayId: string, id: string) => Promise<void>;
}

/** A short note and photos for each day of the trip, and all of it as a page to send or print. */
export function JournalDialog({ trip, day, photos, onClose }: { trip: Trip; day?: number; photos: JournalPhotos; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const [index, setIndex] = useState(() => Math.max(0, Math.min(trip.days.length - 1, day ?? defaultDayIndex(trip, new Date()))));
  const [busy, setBusy] = useState<"photos" | "page">();
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const current = trip.days[index];
  const shown = current ? photos.of(current.id) : [];
  const written = trip.days.some((d) => trip.journal?.[d.id] || photos.of(d.id).length);

  const add = async (files: File[]) => {
    setBusy("photos");
    setError(undefined);
    try {
      await photos.add(current.id, await Promise.all(files.map(shrinkPhoto)));
    } catch (err) {
      console.warn("Could not add the photo:", err);
      setError(t("journal.photoFailed"));
    } finally {
      setBusy(undefined);
    }
  };

  const page = async () => {
    setBusy("page");
    setError(undefined);
    try {
      const byDay = new Map<string, string[]>();
      for (const d of trip.days) byDay.set(d.id, await Promise.all(photos.of(d.id).map((p) => dataUrl(p.url))));
      // The note typed a moment ago may not be in `trip` yet.
      const latest = useStore.getState().trips[trip.id] ?? trip;
      download(new Blob([journalHtml(latest, byDay, lang)], { type: "text/html;charset=utf-8" }), `${fileBase(`${trip.name} ${t("journal.title")}`)}.html`);
    } catch (err) {
      console.warn("Could not make the journal page:", err);
      setError(t("journal.pageFailed"));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <Modal
      title={t("journal.title")}
      onClose={onClose}
      footer={
        <button className="btn primary" disabled={!written || !!busy} onClick={() => void page()}>
          {busy === "page" ? <Spinner /> : null} {t("journal.page")}
        </button>
      }
    >
      {!current ? (
        <p className="muted">{t("journal.noDays")}</p>
      ) : (
        <>
          <select value={index} aria-label={t("journal.day")} onChange={(e) => setIndex(Number(e.target.value))}>
            {trip.days.map((d, i) => (
              <option key={d.id} value={i}>
                {trip.journal?.[d.id] || photos.of(d.id).length ? "✓ " : ""}
                {tripDayTitle(trip, i, lang)}
              </option>
            ))}
          </select>
          <DayNote key={current.id} trip={trip} dayId={current.id} />
          {current.itemIds
            .map((id) => trip.items[id])
            .filter((item) => item?.dive?.log?.length)
            .map((item) => (
              <div key={item.id} className="small">
                🤿 <strong>{item.title}</strong>: {divesLine(item, lang)}
              </div>
            ))}
          {shown.length > 0 && (
            <div className="journal-photos">
              {shown.map((p) => (
                <figure key={p.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- the user's own file, not an asset to optimise */}
                  <img src={p.url} alt={p.name} loading="lazy" decoding="async" />
                  <button
                    className="icon-btn"
                    aria-label={t("attachments.remove", { name: p.name })}
                    onClick={() => confirm(t("vouchers.removeConfirm", { name: p.name })) && void photos.remove(current.id, p.id)}
                  >
                    ✕
                  </button>
                </figure>
              ))}
            </div>
          )}
          <button className="btn" style={{ justifySelf: "start" }} disabled={!!busy} onClick={() => input.current?.click()}>
            {busy === "photos" ? <Spinner /> : <Icon name="image" />} {t("journal.addPhotos")}
          </button>
          {error && <div className="error" role="alert">{error}</div>}
          <p className="muted small">{t("journal.hint")}</p>
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (files.length) void add(files);
            }}
          />
        </>
      )}
    </Modal>
  );
}

const SAVE_MS = 600;

/** Saved a moment after typing stops, and at once when the day or the dialog is left. */
function DayNote({ trip, dayId }: { trip: Trip; dayId: string }) {
  const t = useT();
  const [note, setNote] = useState(trip.journal?.[dayId]?.note ?? "");
  const pending = useRef<string>(undefined);
  const save = useRef(() => {
    const text = pending.current;
    if (text === undefined) return;
    pending.current = undefined;
    const { trips, updateTrip } = useStore.getState();
    if (trips[trip.id]) updateTrip(trip.id, { journal: withJournalNote(trips[trip.id], dayId, text) });
  });
  useEffect(() => {
    const flush = save.current;
    return () => flush();
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => save.current(), SAVE_MS);
    return () => clearTimeout(timer);
  }, [note]);
  return (
    <textarea
      className="journal-note"
      rows={6}
      maxLength={5000}
      value={note}
      placeholder={t("journal.placeholder")}
      aria-label={t("journal.note")}
      onChange={(e) => {
        pending.current = e.target.value;
        setNote(e.target.value);
      }}
      onBlur={() => save.current()}
    />
  );
}

async function dataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Photo: ${res.status}`);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
