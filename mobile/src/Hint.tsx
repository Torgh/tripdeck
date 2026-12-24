import { Icon } from "@/components/Icon";
import { useState } from "react";
import { useT } from "@/lib/useLang";

/** The hints already read on this phone. */
const hintKey = (id: string) => `tripdeck.hint.${id}`;
function wasRead(id: string): boolean {
  try {
    return localStorage.getItem(hintKey(id)) !== null;
  } catch {
    // Without storage it could never be put away: better not to nag.
    return true;
  }
}

/** The hint is no longer needed: what it says has just been done. */
export function markHintRead(id: string) {
  try {
    localStorage.setItem(hintKey(id), "1");
  } catch {
    // Without storage no hint is shown at all.
  }
}

/** Something the app can do that nothing on the screen shows, said once where it is useful. */
export function Hint({ id, text, action }: { id: "share" | "voucherSync" | "widget"; text: string; action?: { label: string; onSelect: () => void } }) {
  const t = useT();
  const [read, setRead] = useState(() => wasRead(id));
  if (read) return null;
  const done = () => {
    setRead(true);
    markHintRead(id);
  };
  return (
    <div className="hint" role="note">
      <span className="small"><Icon name="bulb" size={14} /> {text}</span>
      <div className="hint-actions">
        <button className="btn small ghost" onClick={done}>
          {t("hint.gotIt")}
        </button>
        {action && (
          <button
            className="btn small"
            onClick={() => {
              done();
              action.onSelect();
            }}
          >
            {action.label}
          </button>
        )}
      </div>
    </div>
  );
}
