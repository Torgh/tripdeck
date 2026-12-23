import { useEffect, useRef } from "react";
import { Icon, type IconName } from "@/components/Icon";

export interface Action {
  icon: IconName;
  label: string;
  hint?: string;
  /** Something needs doing there: a count beside the label. */
  count?: number;
  disabled?: boolean;
  danger?: boolean;
  /** One of several choices: whether it is the current one. */
  checked?: boolean;
  onSelect: () => void;
}

/** A menu as a sheet from the bottom of the screen; Android's back button or a tap outside closes it. */
export function ActionSheet({
  title,
  actions,
  onClose,
}: {
  title: string;
  actions: (Action | false | undefined)[];
  onClose: () => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    const back = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    // App listens for "app-back" and leaves the trip only when nobody took it.
    window.addEventListener("app-back", back);
    return () => window.removeEventListener("app-back", back);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet actions" role="menu" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-title">{title}</div>
        {actions
          .filter((a): a is Action => !!a)
          .map((a, i) => (
            <button
              key={a.label}
              ref={i === 0 ? first : undefined}
              role={a.checked === undefined ? "menuitem" : "menuitemradio"}
              aria-checked={a.checked}
              className={`sheet-item${a.danger ? " danger" : ""}`}
              disabled={a.disabled}
              onClick={() => {
                onClose();
                a.onSelect();
              }}
            >
              <Icon name={a.icon} size={20} />
              <span className="grow">
                {a.label}
                {a.hint && <span className="muted small sheet-hint">{a.hint}</span>}
              </span>
              {a.checked && <Icon name="check" size={20} />}
              {!!a.count && <span className="sheet-count">{a.count}</span>}
            </button>
          ))}
      </div>
    </div>
  );
}
