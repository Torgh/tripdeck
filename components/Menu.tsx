"use client";

import type { ReactNode } from "react";
import { useMenu } from "./useMenu";

export interface MenuEntry {
  label: string;
  hint?: string;
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

/** A button opening a short list of actions; closes on a choice, a click outside or Escape (useMenu). */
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
  const { open, setOpen, close, ref, onKeyDown } = useMenu();

  return (
    <div className="menu" ref={ref} onKeyDown={onKeyDown} onPointerDown={(e) => e.stopPropagation()}>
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
                close();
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
