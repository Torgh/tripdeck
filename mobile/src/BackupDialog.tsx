import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { Modal, Spinner } from "@/components/Modal";
import { voucherBytes } from "@/lib/backup";
import { useStore } from "@/lib/store";
import { useLang, useT } from "@/lib/useLang";
import type { Attachment } from "./attachments";
import { allAttachments, sendBackup } from "./backup";
import { megabytes } from "./megabytes";

/** Everything on this phone as one file to keep somewhere else. */
export function BackupDialog({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const trips = useStore((s) => Object.keys(s.trips).length);
  const [files, setFiles] = useState<Attachment[]>();
  const [withFiles, setWithFiles] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    allAttachments().then(setFiles, () => setFailed(true));
  }, []);

  const size = megabytes(voucherBytes(files ?? []), lang);
  const make = async () => {
    setBusy(true);
    setFailed(false);
    try {
      if (await sendBackup(withFiles ? files! : [])) return onDone();
    } catch (err) {
      console.warn("Could not make the backup:", err);
      setFailed(true);
    }
    setBusy(false);
  };

  return (
    <Modal
      title={t("backup.title")}
      onClose={onClose}
      footer={
        <button className="btn primary grow" disabled={busy || !files || !trips} onClick={() => void make()}>
          {busy ? <Spinner /> : <Icon name="export" size={18} />}
          {t("backup.make")}
        </button>
      }
    >
      <p>{t("backup.intro")}</p>
      <section className="set-group">
        <h3>{t("backup.inFile")}</h3>
        <div className="set-box">
          <div className="set-row">
            <Icon name="check" size={20} />
            <span className="set-text">
              <strong>{t("backup.trips", { n: trips })}</strong>
              <span>{t("backup.tripsHint")}</span>
            </span>
          </div>
          {!!files?.length && (
            <label className="set-row">
              <input type="checkbox" checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} />
              <span className="set-text">
                <strong>{t("backup.files")}</strong>
                <span>{t("backup.filesSize", { n: files.length, size })}</span>
              </span>
            </label>
          )}
        </div>
      </section>
      <p className="set-note">
        <Icon name="lock" size={18} />
        <span>{t("backup.health")}</span>
      </p>
      <p className="muted small">{t("backup.where")}</p>
      {failed && (
        <p className="error" role="alert">
          {t("backup.failed")}
        </p>
      )}
    </Modal>
  );
}
