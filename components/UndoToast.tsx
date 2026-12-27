"use client";

import { useEffect } from "react";
import { undo, useUndo } from "@/lib/undo";
import { useT } from "@/lib/useLang";
import { Icon } from "./Icon";

/** How long the note stays up after a change; Ctrl+Z works for longer. */
const SHOWN_MS = 8000;

/** Where typing has its own Ctrl+Z. */
function editsText(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/** "Moved "Valletta old town" · Undo" after a change on the board, and Ctrl+Z (⌘Z) for the latest ones. */
export function UndoToast({ tripId, inDialog }: { tripId: string; /** Part of a dialog, which covers the one on the page. */ inDialog?: boolean }) {
  const t = useT();
  const shown = useUndo((s) => s.shown);
  const dismiss = useUndo((s) => s.dismiss);
  const visible = shown?.tripId === tripId ? shown : undefined;

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(dismiss, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [visible, dismiss]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The page's own note and a dialog's both listen: one change back per key press.
      if (e.defaultPrevented) return;
      if (e.key.toLowerCase() !== "z" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (editsText(e.target)) return;
      if (undo(tripId)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tripId]);

  if (!visible) return null;
  return (
    <div className={`undo-toast${inDialog ? " in-dialog" : ""}`} role="status">
      <span className="grow">{visible.label}</span>
      <button className="undo-btn" onClick={() => undo(tripId)} title="Ctrl+Z">
        {t("undo.button")}
      </button>
      <button className="icon-btn" onClick={dismiss} aria-label={t("undo.dismiss")} title={t("undo.dismiss")}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
