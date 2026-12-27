import { useState } from "react";
import { Modal } from "@/components/Modal";
import { tripDayTitle } from "@/lib/itinerary";
import { tripPlanText } from "@/lib/planText";
import type { DayTimeline } from "@/lib/timeline";
import type { Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { shareText } from "./share";

/**
 * The plan and a question as text for the Claude app, through Android's share sheet. The app cannot
 * reach the trips on this phone, so it only advises; what it says is entered by hand.
 */
export function AskClaudeDialog({
  trip,
  timelines,
  day,
  initialQuestion = "",
  onClose,
}: {
  trip: Trip;
  timelines: DayTimeline[];
  /** Opened from this day's menu: only that day is sent, unless changed. */
  day?: number;
  initialQuestion?: string;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const [question, setQuestion] = useState(initialQuestion);
  const [scope, setScope] = useState(day);
  const [notes, setNotes] = useState(true);
  const [prices, setPrices] = useState(false);
  const [references, setReferences] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const text = () => tripPlanText(trip, timelines, { lang, question, day: scope, notes, prices, references });
  const send = () => shareText(text(), trip.name).then((sent) => sent && onClose(), () => setFailed(true));
  const copy = () =>
    navigator.clipboard.writeText(text()).then(
      () => setCopied(true),
      () => setFailed(true),
    );
  /** What was copied is no longer what is chosen. */
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setCopied(false);
  };
  const box = (label: string, checked: boolean, set: (v: boolean) => void) => (
    <label>
      <input type="checkbox" checked={checked} onChange={(e) => change(set)(e.target.checked)} />
      {label}
    </label>
  );

  return (
    <Modal
      title={t("ask.title")}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={copy}>
            {t(copied ? "common.copied" : "common.copy")}
          </button>
          <button className="btn primary" onClick={send}>
            {t("ask.send")}
          </button>
        </>
      }
    >
      <p className="muted small">{t("ask.intro")}</p>
      <label>
        {t("ask.question")}
        <textarea rows={4} value={question} placeholder={t("ask.placeholder")} onChange={(e) => change(setQuestion)(e.target.value)} />
      </label>
      <label>
        {t("ask.scope")}
        <select value={scope ?? ""} onChange={(e) => change(setScope)(e.target.value === "" ? undefined : Number(e.target.value))}>
          <option value="">{t("ask.wholeTrip")}</option>
          {trip.days.map((d, i) => (
            <option key={d.id} value={i}>
              {tripDayTitle(trip, i, lang)}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>{t("ask.include")}</legend>
        {box(t("share.notes"), notes, setNotes)}
        {box(t("share.prices"), prices, setPrices)}
        {box(t("share.references"), references, setReferences)}
      </fieldset>
      {failed && <p className="error" role="alert">{t("ask.failed")}</p>}
    </Modal>
  );
}
