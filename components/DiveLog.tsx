"use client";

import { useState } from "react";
import { actualEnd, profilePath, sortedLog } from "@/lib/diveLog";
import { flightSoon, flyFrom } from "@/lib/diveSafety";
import { localIsoDate, tripDayDate, tripDayTitle } from "@/lib/itinerary";
import { useStore } from "@/lib/store";
import { formatDecimal, formatHm, isoDate } from "@/lib/time";
import type { DayTimeline } from "@/lib/timeline";
import type { DiveDetails, DiveLogEntry, Item, Trip } from "@/lib/types";
import { undoable } from "@/lib/undo";
import { useLang, useT } from "@/lib/useLang";
import { Icon } from "./Icon";

/** Whether the card's day has come, by this device's calendar. */
function hasCome(trip: Trip, itemId: string): boolean {
  const day = tripDayDate(trip, trip.days.findIndex((d) => d.itemIds.includes(itemId)));
  return !!day && isoDate(day) <= localIsoDate(new Date());
}

/** Whether there is anything to show or type in: the day has come, a flight follows, or dives are logged. */
export function hasDiveLog(trip: Trip, timelines: DayTimeline[], item: Item): boolean {
  if (item.type !== "dive" || !trip.days.some((d) => d.itemIds.includes(item.id))) return false;
  return !!item.dive?.log?.length || hasCome(trip, item.id) || flightSoon(trip, timelines, item.id);
}

/** When the diving really ended and from when one can fly, and the dives as they went. */
export function DiveLog({ trip, timelines, item }: { trip: Trip; timelines: DayTimeline[]; item: Item }) {
  const t = useT();
  const lang = useLang();
  const updateItem = useStore((s) => s.updateItem);
  const come = hasCome(trip, item.id);
  const log = sortedLog(item.dive?.log);
  const from = flyFrom(trip, timelines, item.id);
  const set = (patch: Partial<DiveDetails>) => updateItem(trip.id, item.id, { dive: { ...item.dive!, ...patch } });
  const change = (next: DiveLogEntry[]) =>
    undoable(trip.id, t("diveLog.saved", { title: item.title }), () => set({ log: next.length ? next : undefined }));
  const known = actualEnd(item.dive);
  return (
    <div className="dive-log">
      {log.map((dive, i) => (
        <div key={dive.id ?? `own-${i}`} className="dive-line">
          <span className="grow">
            <strong>{dive.site || t("diveLog.dive", { n: i + 1 })}</strong>{" "}
            <span className="small muted">
              {[dive.start, t("diveLog.line", { depth: formatDecimal(dive.maxDepthM, lang), min: Math.round(dive.durationMin) })].filter(Boolean).join(" · ")}
            </span>
          </span>
          {dive.profile && <Profile dive={dive} />}
          {/* One from DiveDeck is changed there. */}
          {!dive.id && (
            <button className="icon-btn" aria-label={t("diveLog.remove", { n: i + 1 })} title={t("diveLog.remove", { n: i + 1 })} onClick={() => change((item.dive?.log ?? []).filter((d) => d !== dive))}>
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
      ))}
      {come && (
        <div className="dive-ended">
          <label>
            {t("diveLog.ended")}
            <input type="time" value={item.dive?.endedAt ?? (known === undefined ? "" : formatHm(known))} onChange={(e) => set({ endedAt: e.target.value || undefined })} />
          </label>
          {known === undefined && (
            <button type="button" className="btn small" onClick={() => set({ endedAt: formatHm(new Date().getHours() * 60 + new Date().getMinutes()) })}>
              {t("diveLog.now")}
            </button>
          )}
        </div>
      )}
      {from && (
        <p className="small dive-fly">
          <span aria-hidden>✈️</span>{" "}
          {t(from.actual ? "diveLog.flyFrom" : "diveLog.flyPlanned", { when: `${tripDayTitle({ startDate: trip.startDate }, from.dayIndex, lang)}, ${formatHm(from.min)}`, h: from.hours })}{" "}
          <span className="muted">{t("diveLog.guide")}</span>
        </p>
      )}
      {come && <AddDive onAdd={(dive) => change([...(item.dive?.log ?? []), dive])} />}
    </div>
  );
}

/** The shape of the dive, the surface at the top. */
function Profile({ dive }: { dive: DiveLogEntry }) {
  const t = useT();
  const lang = useLang();
  return (
    <svg className="dive-profile" viewBox="0 -2 100 32" preserveAspectRatio="none" role="img" aria-label={t("diveLog.profile", { depth: formatDecimal(dive.maxDepthM, lang) })}>
      <path d={profilePath(dive.profile!, 100, 28)} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function AddDive({ onAdd }: { onAdd: (dive: DiveLogEntry) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [depth, setDepth] = useState("");
  const [minutes, setMinutes] = useState("");
  const [start, setStart] = useState("");
  const [maxDepthM, durationMin] = [Number(depth.replace(",", ".")), Number(minutes)];
  const ok = maxDepthM > 0 && maxDepthM <= 350 && durationMin > 0 && durationMin <= 1440;
  if (!open) {
    return (
      <button type="button" className="btn small dive-add" onClick={() => setOpen(true)}>
        <Icon name="plus" size={14} /> {t("diveLog.add")}
      </button>
    );
  }
  return (
    <form
      className="dive-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        onAdd({ maxDepthM, durationMin: Math.round(durationMin), ...(start ? { start } : {}) });
        setOpen(false);
        setDepth("");
        setMinutes("");
        setStart("");
      }}
    >
      <label>
        {t("diveLog.depth")}
        <input inputMode="decimal" autoFocus value={depth} onChange={(e) => setDepth(e.target.value)} />
      </label>
      <label>
        {t("diveLog.minutes")}
        <input inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
      </label>
      <label>
        {t("diveLog.start")}
        <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
      </label>
      <div className="row">
        <button className="btn small primary" disabled={!ok}>
          {t("common.save")}
        </button>
        <button type="button" className="btn small ghost" onClick={() => setOpen(false)}>
          {t("common.cancel")}
        </button>
      </div>
    </form>
  );
}
