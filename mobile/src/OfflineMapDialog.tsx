import { useState } from "react";
import { Modal } from "@/components/Modal";
import { LOCALE } from "@/lib/i18n";
import { coversTrip, tripPoints } from "@/lib/mapTiles";
import type { Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { downloadMap, removeMap, useMapPacks } from "./offlineMap";
import { useOnline } from "./useOnline";

/** Keeps the map of the trip's places on the phone, to use without internet. */
export function OfflineMapDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const online = useOnline();
  const pack = useMapPacks((s) => s.packs[trip.id]);
  const progress = useMapPacks((s) => s.progress);
  const [failed, setFailed] = useState(false);
  const mine = progress?.tripId === trip.id;
  const empty = !tripPoints(trip).length;
  const stale = pack && !coversTrip(pack.points, trip);

  const download = async () => {
    setFailed(false);
    try {
      await downloadMap(trip);
    } catch (err) {
      console.warn("Could not download the map:", err);
      setFailed(true);
    }
  };

  return (
    <Modal
      title={t("offlineMap.title")}
      onClose={onClose}
      footer={
        mine ? (
          <button className="btn" onClick={progress.stop}>
            {t("offlineMap.stop")}
          </button>
        ) : (
          <>
            {pack && (
              <button className="btn danger" onClick={() => removeMap(trip.id)}>
                {t("common.remove")}
              </button>
            )}
            <button className={`btn${pack && !stale ? "" : " primary"}`} disabled={!online || empty || !!progress} onClick={() => void download()}>
              {t(pack ? "offlineMap.again" : "offlineMap.download")}
            </button>
          </>
        )
      }
    >
      <p style={{ margin: 0 }}>{t("offlineMap.intro")}</p>
      {empty ? (
        <p className="muted">{t("offlineMap.noPlaces")}</p>
      ) : mine ? (
        <div role="status">
          <div className="budget-bar">
            <div style={{ width: `${Math.round(progress.done * 100)}%` }} />
          </div>
          <p className="muted small">{t("offlineMap.progress", { percent: Math.round(progress.done * 100) })}</p>
        </div>
      ) : pack ? (
        <p>
          ✓{" "}
          {t("offlineMap.kept", {
            date: new Date(pack.at).toLocaleDateString(LOCALE[lang], { day: "numeric", month: "short" }),
            size: Math.max(1, Math.round(pack.bytes / 1_000_000)),
          })}
        </p>
      ) : null}
      {stale && !mine && <p className="issue warn">{t("offlineMap.stale")}</p>}
      {failed && <p className="error" role="alert">{t("offlineMap.failed")}</p>}
      {!online && !mine && <p className="muted small">{t("offlineMap.needsNet")}</p>}
      <p className="muted small">{t("offlineMap.note")}</p>
    </Modal>
  );
}
