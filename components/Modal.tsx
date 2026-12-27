"use client";

import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { useT } from "@/lib/useLang";
import { useDialogFocus } from "./useDialogFocus";

export function Modal({
  title,
  onClose,
  children,
  footer,
  note,
  wide,
  unsaved = false,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Between the body and the buttons, always in view: what was just done, with its Undo. */
  note?: ReactNode;
  wide?: boolean;
  /** Something was typed that closing would lose: ask first. Cancel in the footer still closes at once. */
  unsaved?: boolean;
}) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const titleId = useId();
  const focus = useDialogFocus();
  const leave = useCallback(() => {
    if (unsaved) setAsking((a) => !a);
    else onClose();
  }, [unsaved, onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && leave();
    // Android's back button in the phone app (mobile/src/App.tsx) closes the dialog, not the trip.
    const onBack = (e: Event) => {
      e.preventDefault();
      leave();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("app-back", onBack);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("app-back", onBack);
    };
  }, [leave]);
  // Closing or reloading the tab would lose it too: the browser asks, in its own words.
  useEffect(() => {
    if (!unsaved) return;
    const onLeavePage = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onLeavePage);
    return () => window.removeEventListener("beforeunload", onLeavePage);
  }, [unsaved]);

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && leave()}>
      <div className={`modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} {...focus}>
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button className="btn ghost" onClick={leave} aria-label={t("common.close")}>
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {note}
        {asking && unsaved ? (
          <div className="modal-foot" role="alertdialog" aria-label={t("common.discardAsk")}>
            <strong className="discard-ask">{t("common.discardAsk")}</strong>
            <button className="btn danger" onClick={onClose}>
              {t("common.discard")}
            </button>
            <button className="btn primary" autoFocus onClick={() => setAsking(false)}>
              {t("common.keepEditing")}
            </button>
          </div>
        ) : (
          footer && <div className="modal-foot">{footer}</div>
        )}
      </div>
    </div>
  );
}

export function Spinner() {
  const t = useT();
  return <span className="spinner" aria-label={t("common.loading")} />;
}
