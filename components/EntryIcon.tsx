import type { EntryLevel } from "@/lib/types";
import { Icon, type IconName } from "./Icon";

const LEVEL_ICON: Record<EntryLevel, IconName> = { ok: "check", action: "edit", warn: "warn", info: "info" };

/** What an entry rule asks for: nothing, something to do, care, or just to know. */
export function EntryIcon({ level, done }: { level: EntryLevel; done?: boolean }) {
  return (
    <span className={`entry-icon ${done ? "ok" : level}`}>
      <Icon name={done ? "check" : LEVEL_ICON[level]} size={16} />
    </span>
  );
}
