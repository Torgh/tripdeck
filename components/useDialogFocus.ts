"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]';

/** Where the focus was when each open dialog appeared: one opened from another returns there once both are gone. */
const openers = new WeakMap<Element, HTMLElement | null>();

/**
 * Keeps the keyboard in the dialog: the focus moves in when it opens (to its autoFocus field, else the dialog
 * itself), Tab goes round inside, and closing it gives the focus back to what opened it.
 */
export function useDialogFocus<T extends HTMLElement = HTMLDivElement>() {
  const panel = useRef<T>(null);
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
