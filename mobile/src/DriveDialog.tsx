import { useState } from "react";
import { Modal } from "@/components/Modal";
import { LOCALE } from "@/lib/i18n";
import { syncNow, useSyncState } from "@/lib/sync";
import { useLang, useT } from "@/lib/useLang";
import { connectDrive, disconnectDrive, reconnectDrive, useDrive, type ConnectError } from "./drive";
import { setVoucherSync, syncVouchers, useVoucherSync } from "./voucherSync";
import { useStore } from "@/lib/store";

/** Connecting Google Drive, and how the sync is doing. */
export function DriveDialog({ onClose }: { onClose: () => void }) {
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
      title={t("drive.title")}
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
        ) : undefined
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
      {!email && <p className="muted small">{t("drive.pcFirst")}</p>}
      {(!email || signInAgain) && (
        <button className="btn primary" disabled={busy} onClick={connect}>
          {busy ? <span className="spinner" /> : null}
          {t(signInAgain ? "drive.signIn" : "drive.connect")}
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
      <p className="muted small">{t("drive.privacy")}</p>
    </Modal>
  );
}
