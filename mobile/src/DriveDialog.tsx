import { useState } from "react";
import { Modal } from "@/components/Modal";
import { Icon } from "@/components/Icon";
import { SOURCE_URL } from "@/lib/about";
import { LOCALE } from "@/lib/i18n";
import { rich } from "@/lib/i18n/rich";
import { syncNow, useSyncState } from "@/lib/sync";
import { useLang, useT } from "@/lib/useLang";
import { connectDrive, disconnectDrive, reconnectDrive, useDrive, type ConnectError } from "./drive";
import { setVoucherSync, syncVouchers, useVoucherSync } from "./voucherSync";
import { useStore } from "@/lib/store";

/** Connecting Google Drive, and how the sync is doing. */
export function DriveDialog({ onBackup, onClose }: { onBackup?: () => void; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const { email, signInAgain } = useDrive();
  const sync = useSyncState((s) => s.state);
  const vouchers = useVoucherSync();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ConnectError>();

  const [reconnected, setReconnected] = useState(false);

  const run = async (sign: () => Promise<ConnectError | undefined>) => {
    setBusy(true);
    setError(undefined);
    setReconnected(false);
    const failed = await sign();
    setError(failed);
    setBusy(false);
    return !failed;
  };
  const connect = () => run(connectDrive);
  const reconnect = async () => {
    if (!(await run(reconnectDrive))) return;
    setReconnected(true);
    void syncVouchers(Object.keys(useStore.getState().trips));
  };
  const disconnect = () => {
    if (confirm(t("drive.disconnectConfirm"))) void disconnectDrive();
  };

  return (
    <Modal
      title={t(email ? "drive.title" : "drive.name")}
      onClose={onClose}
      footer={
        email ? (
          <>
            <button className="btn danger" onClick={disconnect}>
              {t("drive.disconnect")}
            </button>
            {!signInAgain && (
              <button className="btn primary" onClick={() => void syncNow()}>
                {t("drive.syncNow")}
              </button>
            )}
          </>
        ) : (
          <>
            {onBackup && (
              <button className="btn" onClick={onBackup}>
                <Icon name="export" size={18} />
                {t("backup.title")}
              </button>
            )}
            <button className="btn primary grow" disabled={busy} onClick={connect}>
              {busy ? <span className="spinner" /> : <Icon name="cloud" size={18} />}
              {t("drive.connect")}
            </button>
          </>
        )
      }
    >
      {email && (
        <div className="drive-account">
          <strong>{email}</strong>
          <span className="muted small" role="status">
            {signInAgain
              ? t("drive.signInAgain")
              : sync.status === "ok"
                ? t("drive.synced", { time: new Date(sync.at).toLocaleTimeString(LOCALE[lang], { hour: "2-digit", minute: "2-digit" }) })
                : sync.status === "error"
                  ? t("drive.notSynced")
                  : t("sync.syncing")}
          </span>
          {!signInAgain && sync.status === "error" && <span className="error small" role="alert">{sync.message}</span>}
          {!signInAgain && (
            <div className="drive-reconnect">
              <button className={`btn small${sync.status === "error" ? " primary" : ""}`} disabled={busy} onClick={reconnect}>
                {busy ? <span className="spinner" /> : null}
                {t("drive.reconnect")}
              </button>
              <span className="muted small" role="status">
                {t(reconnected ? "drive.reconnected" : "drive.reconnectHint")}
              </span>
            </div>
          )}
        </div>
      )}
      <p>{t(email ? "drive.how" : "drive.intro")}</p>
      {!email && (
        <>
          <p className="set-note warn">{rich(t("drive.setupFirst"), { b: (s) => <strong>{s}</strong> })}</p>
          <ol className="set-steps">
            {(["step1", "step2", "step3"] as const).map((step) => (
              <li key={step}>
                <span className="set-text">
                  <strong>{t(`drive.${step}`)}</strong>
                  <span>{t(`drive.${step}Hint`)}</span>
                </span>
              </li>
            ))}
          </ol>
          <a className="set-link" href={`${SOURCE_URL}/wiki/Phone-app`} target="_blank" rel="noreferrer">
            <Icon name="open" size={18} />
            {t("drive.guide")}
          </a>
        </>
      )}
      {signInAgain && (
        <button className="btn primary" disabled={busy} onClick={connect}>
          {busy ? <span className="spinner" /> : null}
          {t("drive.signIn")}
        </button>
      )}
      {error && error !== "cancelled" && <p className="error" role="alert">{t(`drive.error.${error}`)}</p>}
      {email && !signInAgain && (
        <label className="row drive-vouchers">
          <input type="checkbox" checked={vouchers.on} onChange={(e) => void setVoucherSync(e.target.checked)} />
          <span>
            <strong>{t("drive.vouchers")}</strong>
            <br />
            <span className="muted small">{t("drive.vouchersHint")}</span>
            {vouchers.on && vouchers.failed && <span className="error small" role="alert"> {t("drive.vouchersFailed")}</span>}
          </span>
        </label>
      )}
      <p className="muted small">{t(email ? "drive.privacy" : "drive.without")}</p>
    </Modal>
  );
}
