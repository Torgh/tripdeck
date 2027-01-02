import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { Modal, Spinner } from "@/components/Modal";
import { planRestore, type Backup, type RestoreStep } from "@/lib/backup";
import { LOCALE } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { useLang, useT } from "@/lib/useLang";
import { allAttachments, restore } from "./backup";
import { megabytes } from "./megabytes";

/** What a backup would bring back, trip by trip, before anything changes. */
export function RestoreDialog({
  file,
  backup,
  onDone,
  onClose,
}: {
  file: File;
  backup: Backup;
  /** `failed`: how many vouchers could not be read. */
  onDone: (trips: number, failed: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const [steps, setSteps] = useState<RestoreStep[]>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    allAttachments().then(
      (files) => setSteps(planRestore(backup, useStore.getState().trips, new Set(files.map((a) => a.id)))),
      () => setFailed(true),
    );
  }, [backup]);

  const changes = steps?.filter((s) => s.kind !== "same").length ?? 0;
  const run = async () => {
    setBusy(true);
    try {
      onDone(changes, await restore(backup, steps!));
    } catch (err) {
      console.warn("Could not restore the backup:", err);
      setFailed(true);
      setBusy(false);
    }
  };
  const hint = ({ kind, trip, vouchers, newerHere }: RestoreStep) => {
    if (kind === "same") return t("restore.sameHint");
    const files = vouchers.length ? ` ${t("restore.files", { n: vouchers.length })}` : "";
    if (kind === "merge") return t(newerHere ? "restore.newerHere" : "restore.mergeHint") + files;
    return `${t("home.days", { n: trip.days.length })}.${files}`;
  };

  return (
    <Modal
      title={t("restore.title")}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </button>
          <button className="btn primary grow" disabled={busy || !changes} onClick={() => void run()}>
            {busy ? <Spinner /> : <Icon name="import" size={18} />}
            {t(changes || !steps ? "restore.run" : "restore.nothing", { n: changes })}
          </button>
        </>
      }
    >
      <div className="restore-file">
        <span className="voucher-kind">
          <Icon name="file" size={22} />
        </span>
        <span className="set-text">
          <strong>{file.name}</strong>
          <span>
            {new Date(backup.createdAt).toLocaleDateString(LOCALE[lang], { day: "numeric", month: "long", year: "numeric" })}, {megabytes(file.size, lang)}
          </span>
        </span>
      </div>
      <section className="set-group">
        <h3>{t("restore.what")}</h3>
        <div className="set-box">
          {(steps ?? []).map((s) => (
            <div key={s.trip.id} className="set-row">
              <span className="set-text">
                <strong>{s.trip.name}</strong>
                <span>{hint(s)}</span>
              </span>
              <span className={`set-chip ${s.kind}`}>{t(`restore.${s.kind}`)}</span>
            </div>
          ))}
        </div>
      </section>
      <p>{t("restore.safe")}</p>
      {failed && (
        <p className="error" role="alert">
          {t("restore.failed")}
        </p>
      )}
    </Modal>
  );
}
