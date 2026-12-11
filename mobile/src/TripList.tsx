import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { demoTrip } from "@/lib/demo";
import { nextTripId, sortTrips, tripCountdown, tripDates } from "@/lib/itinerary";
import { rich } from "@/lib/i18n/rich";
import type { Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";

interface Props {
  trips: Trip[];
  now: Date;
  onOpen: (id: string) => void;
  onImport: () => void;
  onDemo: () => void;
  onDelete: (id: string) => void;
}

const code = (s: string) => <code>{s}</code>;

/** How long a finger rests on a trip before its menu opens. */
const HOLD_MS = 450;

export function TripList({ trips, now, onOpen, onImport, onDemo, onDelete }: Props) {
  const t = useT();
  const lang = useLang();
  const sorted = sortTrips(trips, now);
  const next = nextTripId(trips, now);
  const demo = useMemo(() => demoTrip(), []);
  const [menuFor, setMenuFor] = useState<Trip>();
  const coming = sorted.filter((trip) => tripCountdown(trip, now, lang).phase !== "ended");
  const earlier = sorted.filter((trip) => tripCountdown(trip, now, lang).phase === "ended");

  const tripCard = (trip: Trip) => {
    const days = trip.days.length;
    const countdown = tripCountdown(trip, now, lang);
    const tone = countdown.phase === "ended" ? " ended" : trip.id === next ? " next" : "";
    return (
      <div key={trip.id} className="trip-row">
        <div className="trip-deck">
          <HoldButton className="trip-card" onTap={() => onOpen(trip.id)} onHold={() => setMenuFor(trip)}>
            <img src="./trip-thumb.svg" alt="" className="trip-thumb" />
            <span className="trip-text">
              <span className="trip-name">{trip.name}</span>
              <span className="muted small">
                {trip.destination} · {tripDates(trip, lang)}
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
    <div className="screen">
      <header className="appbar">
        <img src="./icon.svg" alt="" className="logo" />
        <h1 className="grow">TripDeck</h1>
        {sorted.length > 0 && (
          <button className="icon-btn accent" aria-label={t("phone.importTrip")} title={t("phone.importTrip")} onClick={onImport}>
            <Icon name="plus" size={22} />
          </button>
        )}
      </header>

      <main className="content">
        {sorted.length === 0 && (
          // An empty deck: a slot for the first trip, and the demo as a real trip tile.
          <div className="first-trip">
            <button className="first-slot" onClick={onImport}>
              <span className="first-plus" aria-hidden>
                +
              </span>
              <span className="trip-text">
                <span className="trip-name">{t("home.firstSlot")}</span>
                <span className="muted small">{rich(t("phone.importFirst"), { code })}</span>
              </span>
            </button>
            <p className="muted small first-or">{t("phone.lookAround")}</p>
            {demoTile}
            <p className="first-how muted small">{rich(t("phone.howTo"), { b: (s) => <b>{s}</b> })}</p>
          </div>
        )}

        {coming.length > 0 && <h2 className="list-group">{t("phone.comingUp")}</h2>}
        {coming.map(tripCard)}
        {earlier.length > 0 && <h2 className="list-group">{t("phone.earlier")}</h2>}
        {earlier.map(tripCard)}

        {sorted.length > 0 && (
          <>
            <h2 className="list-group">{t("phone.tryIt")}</h2>
            <div className="trip-row">{demoTile}</div>
            <p className="muted small center">
              {t("phone.holdHint")} {t("home.importNote")}
            </p>
          </>
        )}
      </main>
      {menuFor && (
        <TripMenu
          trip={menuFor}
          onOpen={() => onOpen(menuFor.id)}
          onRemove={() => {
            if (confirm(t("phone.removeConfirm", { name: menuFor.name }))) onDelete(menuFor.id);
          }}
          onClose={() => setMenuFor(undefined)}
        />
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

/** What a held trip offers, as a sheet from the bottom of the screen. */
function TripMenu({ trip, onOpen, onRemove, onClose }: { trip: Trip; onOpen: () => void; onRemove: () => void; onClose: () => void }) {
  const t = useT();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    const back = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    // Android back closes the sheet first (App listens for "app-back").
    window.addEventListener("app-back", back);
    return () => window.removeEventListener("app-back", back);
  }, [onClose]);
  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="menu" aria-label={trip.name} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-title">{trip.name}</div>
        <button ref={first} role="menuitem" className="sheet-item" onClick={act(onOpen)}>
          <Icon name="open" size={20} />
          {t("phone.open")}
        </button>
        <button role="menuitem" className="sheet-item danger" onClick={act(onRemove)}>
          <Icon name="trash" size={20} />
          {t("phone.removeFromPhone")}
        </button>
      </div>
    </div>
  );
}
