"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useT } from "@/lib/useLang";

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]';

/** Where the focus was when each open dialog appeared: one opened from another returns there once both are gone. */
const openers = new WeakMap<Element, HTMLElement | null>();

/**
 * Keeps the keyboard in the dialog: the focus moves in when it opens (to its autoFocus field, else the dialog
 * itself), Tab goes round inside, and closing it gives the focus back to what opened it.
 */
function useDialogFocus() {
  const panel = useRef<HTMLDivElement>(null);
  // Read while rendering: by the first effect an autoFocus field has already taken it.
  const [opener] = useState(() => {
    const at = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null);
    const outer = at?.closest('[role="dialog"]');
    return { at, before: (outer && openers.get(outer)) ?? null };
  });

  useEffect(() => {
    const el = panel.current!;
    openers.set(el, opener.before ?? opener.at);
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
    return () =>
      queueMicrotask(() => {
        // Another dialog, or a field, may have taken the focus by now.
        const lost = !document.activeElement || document.activeElement === document.body;
        if (el.isConnected || !lost) return;
        [opener.at, opener.before].find((o) => o?.isConnected)?.focus({ preventScroll: true });
      });
  }, [opener]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== "Tab" || e.defaultPrevented) return;
    const all = [...panel.current!.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length > 0);
    if (!all.length) return e.preventDefault();
    const at = document.activeElement;
    const edge = e.shiftKey ? all[0] : all[all.length - 1];
    if (at !== edge && !(e.shiftKey && at === panel.current)) return;
    e.preventDefault();
    (e.shiftKey ? all[all.length - 1] : all[0]).focus();
  };
  return { ref: panel, onKeyDown };
}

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
