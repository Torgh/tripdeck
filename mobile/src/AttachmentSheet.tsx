import { useEffect, useMemo, useRef, useState } from "react";
import type { Item } from "@/lib/types";
import { itemIcon } from "@/lib/types";
import { useT } from "@/lib/useLang";
import { useDialogFocus } from "@/components/useDialogFocus";
import { addAttachment, AttachmentError, type Attachment } from "./attachments";
import { setVoucherSync, removeAttachment, syncVouchers, useVoucherSync } from "./voucherSync";
import { useDrive } from "./drive";
import { urlOfBlob } from "./blobUrl";
import { Hint } from "./Hint";

function useUrls(blobs: Blob[]): string[] {
  return useMemo(() => blobs.map(urlOfBlob), [blobs]);
}

/** Android back closes the sheet (or the picture) before leaving the trip. */
function useBack(onBack: () => void) {
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      onBack();
    };
    window.addEventListener("app-back", handler);
    return () => window.removeEventListener("app-back", handler);
  }, [onBack]);
}

/** A card's vouchers, tickets and QR codes: add, open full screen, remove. On Google Drive too when that is switched on. */
export function AttachmentSheet({
  tripId,
  item,
  attachments,
  onChanged,
  onClose,
}: {
  tripId: string;
  item: Item;
  attachments: Attachment[];
  onChanged: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const focus = useDialogFocus<HTMLElement>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [viewing, setViewing] = useState<Attachment>();
  const signedIn = useDrive((s) => !!s.email);
  const onDrive = useVoucherSync((s) => s.on) && signedIn;
  const signInAgain = useDrive((s) => s.signInAgain);
  // One that was uploaded leaves Drive with the next sync – not now, when the sync is off or signed out.
  const removeText = (a: Attachment) =>
    !a.ref ? "attachments.removeConfirm" : onDrive && !signInAgain ? "attachments.removeEverywhere" : "attachments.removeLater";
  useBack(viewing ? () => setViewing(undefined) : onClose);
  const firstPages = useMemo(() => attachments.map((a) => a.pages[0]), [attachments]);
  const thumbs = useUrls(firstPages);

  const add = async (files: File[]) => {
    setBusy(true);
    setError(undefined);
    try {
      for (const file of files) await addAttachment(tripId, item.id, file);
    } catch (err) {
      const reason = err instanceof AttachmentError ? err.reason : "unreadable";
      setError(t(`attachments.${reason}`));
    } finally {
      setBusy(false);
      onChanged();
      void syncVouchers([tripId]);
    }
  };

  return (
    <>
      <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <section className="sheet" role="dialog" aria-modal="true" aria-label={t("attachments.title", { title: item.title })} tabIndex={-1} {...focus}>
          <header className="sheet-head">
            <h2>
              📎 {itemIcon(item)} {item.title}
            </h2>
            <button className="icon-btn" aria-label={t("common.close")} onClick={onClose}>
              ✕
            </button>
          </header>
          {attachments.length === 0 && <p className="muted small">{t("attachments.empty")}</p>}
          <ul className="attachment-list">
            {attachments.map((a, i) => (
              <li key={a.id}>
                <button className="attachment" onClick={() => setViewing(a)}>
                  <img src={thumbs[i]} alt="" />
                  <span className="attachment-name">
                    {a.name}
                    {a.pages.length > 1 && <span className="muted small"> · {t("attachments.pages", { n: a.pages.length })}</span>}
                  </span>
                </button>
                <button
                  className="icon-btn danger"
                  aria-label={t("attachments.remove", { name: a.name })}
                  onClick={async () => {
                    if (!confirm(t(removeText(a), { name: a.name }))) return;
                    await removeAttachment(a);
                    // The button goes with the attachment; the focus stays in the sheet.
                    focus.ref.current?.focus({ preventScroll: true });
                    onChanged();
                  }}
                >
                  🗑
                </button>
              </li>
            ))}
          </ul>
          {/* One at a time, once there is something to keep. */}
          {attachments.length > 0 &&
            (signedIn && !signInAgain && !onDrive ? (
              <Hint id="voucherSync" text={t("hint.voucherSync")} action={{ label: t("hint.turnOn"), onSelect: () => void setVoucherSync(true) }} />
            ) : (
              <Hint id="share" text={t("hint.share")} />
            ))}
          {error && <div className="issue warn" role="alert">{error}</div>}
          <button className="btn primary wide" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? t("attachments.adding") : t("attachments.add")}
          </button>
          <p className="muted small">{t(onDrive ? "attachments.privacyDrive" : "attachments.privacy")}</p>
          {/* No `accept` filter beyond the kinds: cloud apps often hand over PDFs without a type. */}
          <input
            ref={input}
            type="file"
            accept="image/*,application/pdf,.pdf"
            multiple
            hidden
            onChange={(e) => {
              // Taken out of the input before it is cleared for the next pick.
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (files.length) void add(files);
            }}
          />
        </section>
      </div>
      {/* Over the sheet, so closing it goes back to the attachment it was opened from. */}
      {viewing && <Viewer attachment={viewing} onClose={() => setViewing(undefined)} />}
    </>
  );
}

/** One attachment full screen, its pages one under the other, on white so a QR code scans. */
function Viewer({ attachment, onClose }: { attachment: Attachment; onClose: () => void }) {
  const t = useT();
  const urls = useUrls(attachment.pages);
  const focus = useDialogFocus();
  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={attachment.name} tabIndex={-1} {...focus}>
      <header className="viewer-head">
        <span className="grow">{attachment.name}</span>
        <button className="icon-btn" aria-label={t("common.close")} onClick={onClose}>
          ✕
        </button>
      </header>
      <div className="viewer-pages">
        {urls.map((u, i) => (
          <img key={i} src={u} alt={t("attachments.page", { n: i + 1 })} />
        ))}
      </div>
    </div>
  );
}
