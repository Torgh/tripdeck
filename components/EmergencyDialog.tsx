"use client";

import { useState } from "react";
import { emergencyHtml, emergencyMissing, emergencyParts, insured, isChecked, numbersOf, type EmergencyPart } from "@/lib/emergency";
import { countryName, flag, sourceLabel } from "@/lib/entry";
import { LOCALE } from "@/lib/i18n";
import type { EmergencyContact, Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { EmergencyEdit, type EmergencyPartKey } from "./EmergencyEdit";
import { Icon } from "./Icon";
import { Modal } from "./Modal";

/** Prints a page of its own without leaving this one. */
function printHtml(html: string) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  frame.srcdoc = html;
  frame.onload = () => {
    const page = frame.contentWindow;
    if (!page) return;
    page.onafterprint = () => frame.remove();
    page.focus();
    page.print();
  };
  document.body.append(frame);
}

/**
 * The emergency card on the computer: what the phone will show without internet, and what is still
 * missing. Claude looks the numbers up through MCP (save_emergency), or they are typed in here.
 */
export function EmergencyDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const [edit, setEdit] = useState<EmergencyPartKey>();
  const [copied, setCopied] = useState(false);
  if (edit) return <EmergencyEdit trip={trip} part={edit} onClose={() => setEdit(undefined)} />;

  const date = (iso: string) => new Date(iso).toLocaleDateString(LOCALE[lang], { day: "numeric", month: "short", year: "numeric" });
  const missing = emergencyMissing(trip);
  const ask = t("emergency.ask", { name: trip.name });
  const contactLine = (c: EmergencyContact | undefined) => c && [c.name, c.phone, c.address].filter(Boolean).join(" · ");
  const { diving, countries } = trip.emergency ?? {};

  const about = (part: EmergencyPart): { title: string; detail: string; state: string } => {
    const contactState = (c: EmergencyContact | undefined, checkedAt: string | undefined) =>
      c?.typed || !checkedAt ? t("emergency.typed") : t("emergency.checked", { date: date(checkedAt) });
    switch (part.kind) {
      case "numbers": {
        const c = countries?.[part.code];
        return {
          title: `${flag(part.code)} ${t("emergency.numbers", { country: countryName(part.code, lang) })}`,
          detail: numbersOf(trip, part.code).map((n) => `${t(`emergency.kinds.${n.kind}`)} ${n.phone}`).join(" · ") || t("emergency.nothingYet"),
          state: c && isChecked(c) ? t("emergency.checked", { date: date(c.checkedAt) }) : c?.numbers.length ? t("emergency.typed") : t("emergency.builtIn"),
        };
      }
      case "embassy": {
        const c = countries?.[part.code];
        return {
          title: t("emergency.embassy", { country: countryName(part.code, lang) }),
          detail: c?.embassies?.map(contactLine).join("; ") || t("emergency.nothingYet"),
          state: contactState(c?.embassies?.[0], c?.checkedAt),
        };
      }
      case "stays":
        return { title: t("emergency.stays"), detail: t("emergency.staysHint", { ready: part.ready, total: part.total }), state: t("emergency.ready") };
      case "insurance":
        return {
          title: t("emergency.insurance"),
          detail: insured(trip)
            .map((p) => [p.name, p.insurance?.policy ?? t("emergency.noPolicy")].filter(Boolean).join(": "))
            .join(" · "),
          state: t("emergency.ready"),
        };
      case "hotline":
      case "chamber":
        return {
          title: t(`emergency.${part.kind}`),
          detail: contactLine(diving?.[part.kind]) ?? t(part.kind === "chamber" ? "emergency.askCentre" : "emergency.nothingYet"),
          state: contactState(diving?.[part.kind], diving?.checkedAt),
        };
    }
  };

  const sources = [...Object.values(countries ?? {}).flatMap((c) => c.sources), ...(diving?.sources ?? [])].filter(
    (s, i, all) => all.findIndex((x) => x.url === s.url) === i,
  );

  return (
    <Modal
      wide
      title={
        <>
          {t("emergency.title")}{" "}
          <span className={`em-state${missing ? " missing" : ""}`}>
            <Icon name={missing ? "warn" : "check"} size={13} />
            {missing ? t("emergency.toFill", { n: missing }) : t("emergency.complete")}
          </span>
        </>
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={() => printHtml(emergencyHtml(trip, lang))}>
            {t("emergency.print")}
          </button>
          <button className="btn primary" onClick={onClose}>
            {t("emergency.done")}
          </button>
        </>
      }
    >
      <div className="em-ask">
        <Icon name="spark" size={18} />
        <span className="grow">{t("emergency.claude")}</span>
        <button
          className="btn small"
          title={ask}
          onClick={() =>
            navigator.clipboard?.writeText(ask).then(
              () => setCopied(true),
              () => undefined,
            )
          }
        >
          <Icon name="copy" size={14} /> {t(copied ? "common.copied" : "emergency.copyAsk")}
        </button>
      </div>
      <ul className="em-rows">
        {emergencyParts(trip).map((part) => {
          const { title, detail, state } = about(part);
          const button = t(part.missing ? "common.add" : "common.edit");
          return (
            <li key={"code" in part ? `${part.kind}-${part.code}` : part.kind}>
              <span className="grow">
                <strong>{title}</strong>
                <span className="small muted">{detail}</span>
              </span>
              <span className={`em-state${part.missing ? " missing" : ""}`}>
                <Icon name={part.missing ? "warn" : "check"} size={13} />
                {part.missing ? t("emergency.missing") : state}
              </span>
              <button className="btn small" aria-label={`${button}: ${title}`} onClick={() => setEdit(part)}>
                {button}
              </button>
            </li>
          );
        })}
      </ul>
      {sources.length > 0 && (
        <p className="small muted">
          {t("emergency.sources")}{" "}
          {sources.map((s, i) => (
            <span key={s.url}>
              {i > 0 && " · "}
              <a href={s.url} target="_blank" rel="noreferrer" title={s.title}>
                {sourceLabel(s, sources)}
              </a>
            </span>
          ))}
        </p>
      )}
      <div className="em-private">
        <Icon name="lock" size={16} />
        <span>{t("emergency.phoneOnly")}</span>
      </div>
    </Modal>
  );
}
