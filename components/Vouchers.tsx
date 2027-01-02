"use client";

import { Icon } from "@/components/Icon";
import { useRef, useState } from "react";
import { addVoucher, deleteVoucher, useVouchers, voucherUrl } from "@/lib/useVouchers";
import { useT } from "@/lib/useLang";
import { Spinner } from "./Modal";

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/heic,application/pdf,.pdf";

/** A PDF or a picture, at a glance. */
const VoucherKind = ({ type }: { type: string }) => (
  <span className="voucher-kind">
    <Icon name={type === "application/pdf" ? "file" : "image"} size={20} />
  </span>
);

/** A card's vouchers and tickets in the web app: open, add, remove. */
export function Vouchers({ tripId, itemId }: { tripId: string; itemId: string }) {
  const t = useT();
  const vouchers = useVouchers(tripId).get(itemId) ?? [];
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset>
      <legend>{t("vouchers.title")}</legend>
      {vouchers.length > 0 && (
        <ul className="voucher-list">
          {vouchers.map((v) => (
            <li key={v.id}>
              <VoucherKind type={v.type} />
              <a className="voucher-name" href={voucherUrl(v)} target="_blank" rel="noreferrer">
                {v.name}
              </a>
              <button
                type="button"
                className="voucher-remove"
                aria-label={t("attachments.remove", { name: v.name })}
                disabled={busy}
                onClick={() => confirm(t("vouchers.removeConfirm", { name: v.name })) && void run(() => deleteVoucher(v))}
              >
                <Icon name="trash" size={20} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn small" style={{ justifySelf: "start" }} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Spinner /> : null} {t("attachments.add")}
      </button>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="small muted">{t("vouchers.where")}</div>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length)
            void run(async () => {
              for (const file of files) await addVoucher(tripId, itemId, file);
            });
        }}
      />
    </fieldset>
  );
}

/** The files for a card that is not saved yet: added together with it. */
export function NewVouchers({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  return (
    <fieldset>
      <legend>{t("vouchers.title")}</legend>
      {files.length > 0 && (
        <ul className="voucher-list">
          {files.map((f, i) => (
            <li key={`${i}-${f.name}`}>
              <VoucherKind type={f.type} />
              <span className="voucher-name">{f.name}</span>
              <button
                type="button"
                className="voucher-remove"
                aria-label={t("attachments.remove", { name: f.name })}
                onClick={() => onChange(files.filter((x) => x !== f))}
              >
                <Icon name="trash" size={20} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn small" style={{ justifySelf: "start" }} onClick={() => input.current?.click()}>
        {t("attachments.add")}
      </button>
      <div className="small muted">{t("vouchers.onSave")}</div>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (picked.length) onChange([...files, ...picked]);
        }}
      />
    </fieldset>
  );
}
