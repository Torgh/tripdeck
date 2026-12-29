"use client";

import { useState } from "react";
import { VEHICLE_MODE } from "@/lib/rentals";
import { travellerNamed } from "@/lib/split";
import { newId, useStore } from "@/lib/store";
import { dayDate, daysBetween, isoDate } from "@/lib/time";
import * as ops from "@/lib/tripOps";
import { ROUTABLE_MODES, type TravelMode, type Trip } from "@/lib/types";
import { useT } from "@/lib/useLang";
import { Modal } from "./Modal";
import { TravellersField } from "./People";

const MAX_DAYS = 60;

export function TripSettings({
  trip,
  onDeleted,
  undoableDelete,
  onClose,
}: {
  trip: Trip;
  /** The trip is gone: leave its page. */
  onDeleted: () => void;
  /** The page it leads to offers to undo the deletion; without it, the phone asks first. */
  undoableDelete?: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const updateTrip = useStore((s) => s.updateTrip);
  const deleteTrip = useStore((s) => s.deleteTrip);
  const removeTrip = useStore((s) => s.removeTrip);
  const [asking, setAsking] = useState(false);
  const [form, setForm] = useState({
    name: trip.name,
    destination: trip.destination,
    // An early plan gets today as a starting point once its dates are set.
    startDate: trip.startDate ?? isoDate(new Date()),
    interests: trip.interests,
    defaultMode: trip.defaultMode,
  });
  const [travellers, setTravellers] = useState(trip.travellers);
  /** A name typed in but not added: saving means it too. */
  const [typing, setTyping] = useState("");
  const [datesOpen, setDatesOpen] = useState(!trip.startDate);
  const [timing, setTiming] = useState(trip.timing ?? "");
  const [endDate, setEndDate] = useState(isoDate(dayDate(form.startDate, Math.max(1, trip.days.length) - 1)));
  const dayCount = form.startDate && endDate ? daysBetween(form.startDate, endDate) + 1 : NaN;
  const maxDays = Math.max(MAX_DAYS, trip.days.length);
  const validRange = datesOpen || (dayCount >= 1 && dayCount <= maxDays);
  const movedCards = validRange
    ? trip.days.slice(dayCount).reduce((n, d) => n + d.itemIds.length, 0)
    : 0;

  // Moving the first day keeps the trip length, so the last day moves with it.
  const changeStart = (startDate: string) => {
    if (startDate && form.startDate && endDate) {
      setEndDate(isoDate(dayDate(endDate, daysBetween(form.startDate, startDate))));
    }
    setForm({ ...form, startDate });
  };

  return (
    <Modal
      title={t("tripSettings.title")}
      onClose={onClose}
      footer={asking ? (
        <>
          <strong className="discard-ask">{t("tripSettings.deleteAsk", { name: trip.name })}</strong>
          <button
            className="btn danger"
            onClick={() => {
              removeTrip(trip.id);
              onDeleted();
            }}
          >
            {t("tripSettings.deleteTrip")}
          </button>
          <button className="btn primary" autoFocus onClick={() => setAsking(false)}>
            {t("tripSettings.keep")}
          </button>
        </>
      ) : (
        <>
          <button
            className="btn danger"
            style={{ marginRight: "auto" }}
            onClick={() => {
              if (undoableDelete) return setAsking(true);
              if (confirm(t("tripSettings.deleteConfirm", { name: trip.name }))) {
                deleteTrip(trip.id);
                onDeleted();
              }
            }}
          >
            {t("tripSettings.deleteTrip")}
          </button>
          <button className="btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button
            className="btn primary"
            disabled={!validRange}
            onClick={() => {
              const { startDate, ...fields } = form;
              const last = typing.trim() && !travellerNamed({ travellers }, typing) ? { id: newId(), name: typing.trim() } : undefined;
              const everybody = last ? { ...travellers, [last.id]: last } : travellers;
              // Untouched, they stay as they are now: somebody may have been added elsewhere meanwhile.
              const details = everybody === trip.travellers ? fields : { ...fields, travellers: everybody };
              if (datesOpen) {
                const { days, ideas } = ops.clearDates(trip, timing);
                updateTrip(trip.id, { ...details, startDate: undefined, timing: timing.trim() || undefined, days, ideas });
              } else {
                const { days, ideas } = ops.setDates(trip, startDate, dayCount);
                updateTrip(trip.id, { ...details, startDate, timing: undefined, days, ideas });
              }
              onClose();
            }}
          >
            {t("common.save")}
          </button>
        </>
      )}
    >
      <div className="grid2">
        <label>
          {t("home.tripName")}
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>
          {t("home.destination")}
          <input value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })} />
        </label>
        <label className="row small" style={{ gap: 6, gridColumn: "1 / -1" }}>
          <input
            type="checkbox"
            style={{ width: "auto" }}
            checked={datesOpen}
            onChange={(e) => setDatesOpen(e.target.checked)}
          />
          {t("home.datesOpen")}
        </label>
        {datesOpen ? (
          <label>
            {t("home.timing")}
            <input
              placeholder={t("home.timingPlaceholder")}
              maxLength={120}
              value={timing}
              onChange={(e) => setTiming(e.target.value)}
            />
          </label>
        ) : (
          <>
            <label>
              {t("home.firstDay")}
              <input type="date" value={form.startDate} onChange={(e) => changeStart(e.target.value)} />
            </label>
            <label>
              {t("home.lastDay")}
              <input type="date" min={form.startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </label>
          </>
        )}
        <label>
          {t("tripSettings.defaultMode")}
          <select
            value={form.defaultMode}
            onChange={(e) => setForm({ ...form, defaultMode: e.target.value as TravelMode })}
          >
            {ROUTABLE_MODES.map((m) => (
              <option key={m} value={m}>
                {t(`mode.${m}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {Object.values(trip.items).some((i) => i.rental && VEHICLE_MODE[i.rental.vehicle] === form.defaultMode) && (
        <p className="muted" style={{ fontSize: 13 }}>
          {t("tripSettings.rentedMode")}
        </p>
      )}
      <p className="muted" style={{ fontSize: 13 }}>
        {datesOpen
          ? (trip.days.length ? `${t("tripSettings.days", { n: trip.days.length })} · ` : "") + t("tripSettings.datesOpenHint")
          : !validRange
          ? t("tripSettings.invalidRange", { max: maxDays })
          : t("tripSettings.days", { n: dayCount }) +
            (dayCount > trip.days.length ? t("tripSettings.added", { n: dayCount - trip.days.length }) : "") +
            (dayCount < trip.days.length
              ? t("tripSettings.removed", { n: trip.days.length - dayCount }) +
                (movedCards ? t("tripSettings.cardsMove", { n: movedCards }) : "")
              : "")}
      </p>
      <TravellersField trip={trip} value={travellers} onChange={setTravellers} onTyping={setTyping} />
      <label>
        {t("tripSettings.interests")}
        <input value={form.interests} onChange={(e) => setForm({ ...form, interests: e.target.value })} />
      </label>
    </Modal>
  );
}
