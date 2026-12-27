"use client";

import Link from "next/link";
import { useT } from "@/lib/useLang";
import { Icon } from "./Icon";
import { useMenu } from "./useMenu";

/** "Export" button with a small menu: JSON backup, calendar, read-only copy or printable PDF itinerary. */
export function ExportMenu({
  tripId,
  dated,
  onJson,
  onCalendar,
  onShare,
}: {
  tripId: string;
  /** A calendar needs dates: an early plan with open dates has none. */
  dated: boolean;
  onJson: () => void;
  onCalendar: () => void;
  onShare: () => void;
}) {
  const t = useT();
  const { open, setOpen, close, ref, onKeyDown } = useMenu();

  return (
    <div className="menu" ref={ref} onKeyDown={onKeyDown}>
      <button
        className="btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        title={t("exportMenu.title")}
      >
        <Icon name="export" />
        <span className="label">{t("exportMenu.export")}</span> ▾
      </button>
      {open && (
        <div className="menu-list" role="menu">
          <button
            role="menuitem"
            onClick={() => {
              close();
              onJson();
            }}
          >
            <Icon name="list" />
            <span>
              <strong>JSON</strong>
              <small>{t("exportMenu.json")}</small>
            </span>
          </button>
          <button
            role="menuitem"
            disabled={!dated}
            title={dated ? undefined : t("exportMenu.icsNoDates")}
            onClick={() => {
              close();
              onCalendar();
            }}
          >
            <Icon name="calendar" />
            <span>
              <strong>{t("exportMenu.ics")}</strong>
              <small>{t(dated ? "exportMenu.icsHint" : "exportMenu.icsNoDates")}</small>
            </span>
          </button>
          <button
            role="menuitem"
            onClick={() => {
              close();
              onShare();
            }}
          >
            <Icon name="link" />
            <span>
              <strong>{t("exportMenu.share")}</strong>
              <small>{t("exportMenu.shareHint")}</small>
            </span>
          </button>
          <Link role="menuitem" href={`/trip/print?id=${encodeURIComponent(tripId)}`} onClick={() => setOpen(false)}>
            <Icon name="file" />
            <span>
              <strong>PDF</strong>
              <small>{t("exportMenu.pdf")}</small>
            </span>
          </Link>
        </div>
      )}
    </div>
  );
}
