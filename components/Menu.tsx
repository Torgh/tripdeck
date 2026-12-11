"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export interface MenuEntry {
  label: string;
  hint?: string;
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

/** A button opening a short list of actions; closes on a choice, a click outside or Escape. */
export function Menu({
  label,
  button,
  className = "btn",
  entries,
}: {
  /** The button's accessible name (it may show an icon only). */
  label: string;
  button: ReactNode;
  className?: string;
  entries: (MenuEntry | false | undefined)[];
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="menu" ref={ref} onPointerDown={(e) => e.stopPropagation()}>
      <button
        className={className}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {button}
      </button>
      {open && (
        <div className="menu-list" role="menu">
          {entries.filter((e): e is MenuEntry => !!e).map((e) => (
            <button
              key={e.label}
              role="menuitem"
              disabled={e.disabled}
              title={e.disabled ? e.hint : undefined}
              className={e.danger ? "danger" : undefined}
              onClick={() => {
                setOpen(false);
                e.onSelect();
              }}
            >
              <span>
                <strong>{e.label}</strong>
                {e.hint && <small>{e.hint}</small>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
