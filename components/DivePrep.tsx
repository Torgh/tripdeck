import { Icon } from "./Icon";
import type { PrepChange } from "@/lib/divePrep";
import { prepLabel } from "@/lib/divePrep";
import { divePrepUrl, type DivePrep } from "@/lib/types";
import { useT } from "@/lib/useLang";

/** "Prepared" / "Check prep" on a dive card, opening the preparation in DiveDeck. */
export function DivePrepBadge({ prep, outdated }: { prep: DivePrep; /** The card changed since. */ outdated?: boolean }) {
  const t = useT();
  const status = outdated ? "check" : prep.status;
  const url = divePrepUrl(prep);
  const label = (
    <>
      <Icon name={status === "ready" ? "check" : "warn"} size={12} /> {t(outdated ? "divePrep.outdated" : prepLabel(prep))}
    </>
  );
  const className = `badge prep-${status}`;
  return url ? (
    <a
      className={className}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={[prep.summary, prep.first && t("divePrep.firstNote"), t("divePrepBadge.open")].filter(Boolean).join("\n")}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {label}
    </a>
  ) : (
    <span className={className} title={prep.summary}>
      {label}
    </span>
  );
}

/** That nobody has prepared the dive yet: this is only what the dive log says. */
export function PrepFirstNote({ prep }: { prep: DivePrep }) {
  const t = useT();
  return prep.first ? <p className="muted small" style={{ margin: "4px 0 0" }}>{t("divePrep.firstNote")}</p> : null;
}

/** What changed on the card since the dive was prepared. */
export function PrepOutdated({ changes }: { changes: PrepChange[] }) {
  const t = useT();
  if (!changes.length) return null;
  return (
    <p className="prep-outdated small" role="note">
      <Icon name="warn" size={13} /> {t("divePrep.changed", { parts: changes.map((c) => t(`divePrep.${c}`)).join(", ") })}
    </p>
  );
}
