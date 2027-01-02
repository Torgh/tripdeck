import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { AppVersion } from "@/components/AppVersion";
import { Modal } from "@/components/Modal";
import { NewTripForm } from "@/components/NewTripForm";
import { TripThumb } from "@/components/TripThumb";
import { demoTrip } from "@/lib/demo";
import { groupTrips, nextTripId, tripCountdown, shortTripDates } from "@/lib/itinerary";
import type { Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { ActionSheet } from "./ActionSheet";
import { useDrive, useDriveAttention } from "./drive";
import { Row } from "./SettingsScreen";
import { useInstalledVersion } from "./useInstalledVersion";

interface Props {
  trips: Trip[];
  now: Date;
  onOpen: (id: string) => void;
  onImport: () => void;
  onCreate: (trip: Trip) => void;
  onSend: (trip: Trip) => void;
  onDemo: () => void;
  onDelete: (id: string) => void;
  /** Google Drive: connect it, or see how the sync is doing. */
  onDrive: () => void;
  onSettings: () => void;
}

/** How long a finger rests on a trip before its menu opens. */
const HOLD_MS = 450;

export function TripList({ trips, now, onOpen, onImport, onCreate, onSend, onDemo, onDelete, onDrive, onSettings }: Props) {
  const t = useT();
  const lang = useLang();
  const synced = useDrive((s) => !!s.email);
  const attention = useDriveAttention();
  const { current, coming, earlier } = groupTrips(trips, now);
  const next = nextTripId(trips, now);
  const demo = useMemo(() => demoTrip(), []);
  const [menuFor, setMenuFor] = useState<Trip>();
  const [adding, setAdding] = useState(false);
  const version = useInstalledVersion();

  const tripCard = (trip: Trip) => {
    const days = trip.days.length;
    const countdown = tripCountdown(trip, now, lang);
    const tone = countdown.phase === "ended" ? " ended" : trip.id === next ? " next" : "";
    return (
      <div key={trip.id} className="trip-row">
        <div className="trip-deck">
          <HoldButton className="trip-card" onTap={() => onOpen(trip.id)} onHold={() => setMenuFor(trip)}>
            <TripThumb trip={trip} />
            <span className="trip-text">
              <span className="trip-name">{trip.name}</span>
              <span className="muted small">
                {trip.destination} · {shortTripDates(trip, lang)}
                {days > 0 && ` · ${t("home.days", { n: days })}`}
              </span>
            </span>
            <span className={`countdown${tone}`}>
              <b>{countdown.value}</b>
              <span>{countdown.label}</span>
            </span>
          </HoldButton>
        </div>
      </div>
    );
  };
  // The demo as a trip tile, on an empty list and at the end of a full one.
  const demoTile = (
    <div className="trip-deck">
      <button className="trip-card" onClick={onDemo}>
        <img src="./trip-thumb.svg" alt="" className="trip-thumb" />
        <span className="trip-text">
          <span className="trip-name">{demo.name}</span>
          <span className="muted small">{t("home.demoMeta", { days: t("home.days", { n: demo.days.length }) })}</span>
        </span>
        <span className="try">{t("home.try")}</span>
      </button>
    </div>
  );

  return (
    <div className="screen trips">
      <header className="appbar">
        <img src="./icon.svg" alt="" className="logo" />
        <h1 className="grow">TripDeck</h1>
        <button
          className={`icon-btn${attention ? " attention" : ""}`}
          aria-label={`${t("common.settings")}${attention ? ` – ${t("sync.notSynced")}` : ""}`}
          title={t("common.settings")}
          onClick={onSettings}
        >
          <Icon name={attention ? "warn" : "gear"} size={22} />
        </button>
      </header>

      <main className="content">
        {trips.length === 0 && (
          // An empty deck: a slot for the first trip, and the demo as a real trip tile.
          <div className="first-trip">
            <button className="first-slot" onClick={() => setAdding(true)}>
              <span className="first-plus" aria-hidden>
                +
              </span>
              <span className="trip-text">
                <span className="trip-name">{t("phone.firstTrip")}</span>
                <span className="muted small">{t("phone.firstTripHint")}</span>
              </span>
            </button>
            <p className="muted small first-or">{t("phone.lookAround")}</p>
            {demoTile}
            <section className="set-group first-have">
              <h2>{t("phone.haveTrips")}</h2>
              <div className="set-box">
                <Row icon="import" label={t("phone.importTrip")} hint={t("phone.importHint")} onClick={onImport} />
                {!synced && <Row icon="cloud" label={t("drive.name")} hint={t("drive.ownSetup")} onClick={onDrive} />}
              </div>
            </section>
          </div>
        )}

        {current.length > 0 && <h2 className="list-group">{t("phone.underWay")}</h2>}
        {current.map(tripCard)}
        {coming.length > 0 && <h2 className="list-group">{t("phone.comingUp")}</h2>}
        {coming.map(tripCard)}
        {earlier.length > 0 && <h2 className="list-group">{t("phone.earlier")}</h2>}
        {earlier.map(tripCard)}

        {trips.length > 0 && (
          <>
            <h2 className="list-group">{t("phone.tryIt")}</h2>
            <div className="trip-row">{demoTile}</div>
            <p className="muted small center">
              {t("phone.holdHint")} {!synced && t("phone.importNote")}
            </p>
          </>
        )}
        <p className="muted small center" style={{ marginTop: 16 }}>
          <AppVersion version={version} />
        </p>
      </main>
      {/* Both ways to get a trip, in words and always in reach of the thumb. */}
      <div className="trips-bar">
        <button className="btn primary" onClick={() => setAdding(true)}>
          <Icon name="plus" size={18} />
          {t("home.newTrip")}
        </button>
        <button className="btn" onClick={onImport}>
          <Icon name="import" size={18} />
          {t("phone.importTrip")}
        </button>
      </div>
      {menuFor && (
        <ActionSheet
          title={menuFor.name}
          onClose={() => setMenuFor(undefined)}
          actions={[
            { icon: "open", label: t("phone.open"), onSelect: () => onOpen(menuFor.id) },
            { icon: "screen", label: t("phone.sendToPc"), hint: t("phone.sendToPcHint"), onSelect: () => onSend(menuFor) },
            {
              icon: "trash",
              label: t(synced ? "drive.deleteTrip" : "phone.removeFromPhone"),
              danger: true,
              onSelect: () => {
                if (confirm(t(synced ? "drive.deleteConfirm" : "phone.removeConfirm", { name: menuFor.name }))) onDelete(menuFor.id);
              },
            },
          ]}
        />
      )}
      {adding && (
        <Modal title={t("home.newTrip")} onClose={() => setAdding(false)}>
          <NewTripForm note={t(synced ? "drive.newTripNote" : "phone.newTripNote")} onCreate={onCreate} />
        </Modal>
      )}
    </div>
  );
}

/**
 * A button that also answers a long press (or the context menu: a mouse's right click, a keyboard's
 * menu key) – the trip's menu, in place of a delete button on every row.
 */
function HoldButton({
  className,
  onTap,
  onHold,
  children,
}: {
  className: string;
  onTap: () => void;
  onHold: () => void;
  children: React.ReactNode;
}) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const start = useRef<{ x: number; y: number }>(undefined);
  const held = useRef(false);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => cancel, []);
  return (
    <button
      className={className}
      onPointerDown={(e) => {
        held.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        timer.current = setTimeout(() => {
          held.current = true;
          navigator.vibrate?.(15);
          onHold();
        }, HOLD_MS);
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onContextMenu={(e) => {
        e.preventDefault();
        cancel();
        if (!held.current) {
          held.current = true;
          onHold();
        }
      }}
      onClick={() => {
        if (held.current) held.current = false;
        else onTap();
      }}
    >
      {children}
    </button>
  );
}
