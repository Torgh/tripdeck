"use client";

import { useRef, useState, type RefObject } from "react";
import { createTrip } from "@/lib/store";
import { dayDate, daysBetween, isoDate } from "@/lib/time";
import { ROUTABLE_MODES, type TravelMode, type Trip } from "@/lib/types";
import { lookUpDestination } from "@/lib/useDestination";
import { useT } from "@/lib/useLang";

/** The longest trip the form makes. */
const MAX_DAYS = 60;

/** A new trip, with its dates or still without them. */
export function NewTripForm({
  note,
  destinationRef,
  onCreate,
}: {
  /** Where the trip will be kept, beside the button. */
  note: string;
  destinationRef?: RefObject<HTMLInputElement | null>;
  onCreate: (trip: Trip) => void;
}) {
  const t = useT();
  const [form, setForm] = useState({
    name: "",
    destination: "",
    startDate: isoDate(new Date()),
    days: 5,
    /** An early plan: no dates yet, perhaps not even a number of days. */
    datesOpen: false,
    timing: "",
    openDays: 0,
    interests: "",
    defaultMode: "DRIVE" as TravelMode,
  });

  // A city is seen on foot and by public transport: suggested until one chooses for oneself.
  const chosen = useRef(false);
  const [city, setCity] = useState("");
  const suggestMode = async () => {
    const destination = form.destination.trim();
    if (chosen.current || destination.length < 2) return;
    const area = await lookUpDestination(destination).catch(() => null);
    if (chosen.current) return;
    setCity(area?.city ? destination : "");
    setForm((f) => (f.destination.trim() === destination ? { ...f, defaultMode: area?.city ? "TRANSIT" : "DRIVE" } : f));
  };

  // The last day and the number of days fill each other in.
  const lastDay = form.startDate && form.days >= 1 ? isoDate(dayDate(form.startDate, form.days - 1)) : "";
  const setLastDay = (date: string) => {
    if (!date || !form.startDate) return;
    const days = daysBetween(form.startDate, date) + 1;
    setForm({ ...form, days: Math.min(MAX_DAYS, Math.max(1, days)) });
  };

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    const { datesOpen, timing, openDays, ...rest } = form;
    onCreate(
      createTrip({
        ...rest,
        name: form.name || form.destination || t("home.newTripName"),
        ...(datesOpen ? { startDate: undefined, days: openDays, timing } : {}),
      }),
    );
  };

  return (
    <form className="stack" onSubmit={create}>
      <div className="grid2">
        <label>
          {t("home.destination")}
          <input
            ref={destinationRef}
            required
            placeholder={t("home.destinationPlaceholder")}
            value={form.destination}
            onChange={(e) => setForm({ ...form, destination: e.target.value })}
            onBlur={() => void suggestMode()}
          />
        </label>
        <label>
          {t("home.tripName")}
          <input
            placeholder={t("home.optional")}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
      </div>
      <label className="row small" style={{ gap: 6 }}>
        <input
          type="checkbox"
          style={{ width: "auto" }}
          checked={form.datesOpen}
          onChange={(e) => setForm({ ...form, datesOpen: e.target.checked })}
        />
        {t("home.datesOpen")}
      </label>
      {form.datesOpen ? (
        <>
          <div className="grid2">
            <label>
              {t("home.timing")}
              <input
                placeholder={t("home.timingPlaceholder")}
                maxLength={120}
                value={form.timing}
                onChange={(e) => setForm({ ...form, timing: e.target.value })}
              />
            </label>
            <label>
              {t("home.daysIfKnown")}
              <input
                type="number"
                min={0}
                max={MAX_DAYS}
                value={form.openDays || ""}
                placeholder="?"
                onChange={(e) => setForm({ ...form, openDays: Math.min(MAX_DAYS, Math.max(0, Number(e.target.value) || 0)) })}
              />
            </label>
          </div>
          <p className="muted small">{t("home.datesOpenHint")}</p>
        </>
      ) : (
        <div className="grid3">
          <label>
            {t("home.firstDay")}
            <input
              type="date"
              required
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
            />
          </label>
          <label>
            {t("home.lastDay")}
            <input
              type="date"
              required
              min={form.startDate}
              max={form.startDate ? isoDate(dayDate(form.startDate, MAX_DAYS - 1)) : undefined}
              value={lastDay}
              onChange={(e) => setLastDay(e.target.value)}
            />
          </label>
          <label>
            {t("home.numberOfDays")}
            <input
              type="number"
              min={1}
              max={MAX_DAYS}
              value={form.days}
              onChange={(e) => setForm({ ...form, days: Number(e.target.value) })}
            />
          </label>
        </div>
      )}
      <div className="grid2">
        <label>
          {t("home.interests")}
          <input
            placeholder={t("home.interestsPlaceholder")}
            value={form.interests}
            onChange={(e) => setForm({ ...form, interests: e.target.value })}
          />
        </label>
        <label>
          {t("home.defaultMode")}
          <select
            value={form.defaultMode}
            onChange={(e) => {
              chosen.current = true;
              setCity("");
              setForm({ ...form, defaultMode: e.target.value as TravelMode });
            }}
          >
            {ROUTABLE_MODES.map((m) => (
              <option key={m} value={m}>
                {t(`mode.${m}`)}
              </option>
            ))}
          </select>
          {city && <span className="muted small">{t("home.cityMode", { city })}</span>}
        </label>
      </div>
      <div className="row">
        <span className="muted small grow">{note}</span>
        <button className="btn primary" type="submit">
          {t("home.create")}
        </button>
      </div>
    </form>
  );
}
