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
  /** Opens more choices: an arrow at the end. */
  more?: boolean;
  /** One of several choices: whether it is the current one. */
  checked?: boolean;
  /** A page or another app to open instead. */
  href?: string;
  onSelect?: () => void;
}

/** A menu as a sheet from the bottom of the screen; Android's back button or a tap outside closes it. */
export function ActionSheet({
  title,
  actions,
  groups = [],
  last,
  onClose,
}: {
  title: string;
  actions: (Action | false | undefined)[];
  /** More of them under headings, two in a row: a long menu that still fits the screen. */
  groups?: { title?: string; actions: (Action | false | undefined)[] }[];
  /** Alone at the end, under a line. */
  last?: Action;
  onClose: () => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    opener.current ??= document.activeElement as HTMLElement | null;
    first.current?.focus();
  }, []);
  useEffect(() => {
    const back = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    // App listens for "app-back" and leaves the trip only when nobody took it.
    window.addEventListener("app-back", back);
    return () => window.removeEventListener("app-back", back);
  }, [onClose]);
  const shown = (list: (Action | false | undefined)[]) => list.filter((a): a is Action => !!a);
  const button = (a: Action, ref?: React.Ref<HTMLButtonElement>) => a.href ? (
    <a key={a.label} role="menuitem" className="sheet-item link" href={a.href} target="_blank" rel="noreferrer" onClick={onClose}>
      <Icon name={a.icon} size={20} />
      <span className="grow">{a.label}</span>
    </a>
  ) : (
    <button
      key={a.label}
      ref={ref}
      role={a.checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={a.checked}
      className={`sheet-item${a.danger ? " danger" : ""}`}
      disabled={a.disabled}
      onClick={() => {
        // Before a dialog opens from here, so that closing it returns there.
        opener.current?.focus({ preventScroll: true });
        onClose();
        a.onSelect?.();
      }}
    >
      <Icon name={a.icon} size={20} />
      <span className="grow">
        {a.label}
        {a.hint && <span className="muted small sheet-hint">{a.hint}</span>}
      </span>
      {a.checked && <Icon name="check" size={20} />}
      {a.more && (
        <span className="set-more">
          <Icon name="chevron" size={18} />
        </span>
      )}
      {!!a.count && <span className="sheet-count">{a.count}</span>}
    </button>
  );
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet actions" role="menu" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-title">{title}</div>
        {shown(actions).map((a, i) => button(a, i === 0 ? first : undefined))}
        {groups.map((group, i) => (
          <div key={group.title ?? i} role="group" aria-label={group.title}>
            {group.title && <div className="sheet-group">{group.title}</div>}
            <div className="sheet-pair">{shown(group.actions).map((a) => button(a))}</div>
          </div>
        ))}
        {last && <div className="sheet-last">{button(last)}</div>}
      </div>
    </div>
  );
}
