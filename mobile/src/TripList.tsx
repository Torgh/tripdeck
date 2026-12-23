import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import { NewTripForm } from "@/components/NewTripForm";
import { demoTrip } from "@/lib/demo";
import { nextTripId, sortTrips, tripCountdown, tripDates } from "@/lib/itinerary";
import { rich } from "@/lib/i18n/rich";
import type { Trip } from "@/lib/types";
import { THEME_CHOICES } from "@/lib/theme";
import { useLang, useT } from "@/lib/useLang";
import { useThemeChoice } from "@/lib/useTheme";
import { useSyncState } from "@/lib/sync";
import { ActionSheet } from "./ActionSheet";
import { useDrive } from "./drive";
import { chooseTheme } from "./theme";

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
}

const THEME_ICON = { system: "phone", light: "sun", dark: "moon" } as const;

const code = (s: string) => <code>{s}</code>;

/** How long a finger rests on a trip before its menu opens. */
const HOLD_MS = 450;

export function TripList({ trips, now, onOpen, onImport, onCreate, onSend, onDemo, onDelete, onDrive }: Props) {
  const t = useT();
  const lang = useLang();
  const drive = useDrive();
  const synced = !!drive.email;
  const syncFailed = useSyncState((s) => s.state.status === "error");
  const attention = drive.signInAgain || (synced && syncFailed);
  const sorted = sortTrips(trips, now);
  const next = nextTripId(trips, now);
  const demo = useMemo(() => demoTrip(), []);
  const [menuFor, setMenuFor] = useState<Trip>();
  const theme = useThemeChoice();
  const [themeOpen, setThemeOpen] = useState(false);
  const [adding, setAdding] = useState<"choose" | "new">();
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
        <button className="icon-btn" aria-label={t("settings.themeLabel")} title={t("settings.themeLabel")} onClick={() => setThemeOpen(true)}>
          <Icon name="theme" size={22} />
        </button>
        <button
          className={`icon-btn drive${attention ? " attention" : synced ? " on" : ""}`}
          aria-label={`${t("drive.title")}${attention ? ` – ${t("sync.notSynced")}` : ""}`}
          title={t("drive.title")}
          onClick={onDrive}
        >
          <Icon name={attention ? "warn" : "cloud"} size={22} />
        </button>
        {sorted.length > 0 && (
          <button className="icon-btn accent" aria-label={t("phone.addTrip")} title={t("phone.addTrip")} onClick={() => setAdding("choose")}>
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
            <button className="btn primary" onClick={() => setAdding("new")}>
              <Icon name="plus" size={18} />
              {t("home.newTrip")}
            </button>
            {!synced && (
              <button className="btn" onClick={onDrive}>
                <Icon name="cloud" size={18} />
                {t("drive.connect")}
              </button>
            )}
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
              {t("phone.holdHint")} {!synced && t("phone.importNote")}
            </p>
          </>
        )}
      </main>
      {menuFor && (
        <ActionSheet
          title={menuFor.name}
          onClose={() => setMenuFor(undefined)}
          actions={[
            { icon: "open", label: t("phone.open"), onSelect: () => onOpen(menuFor.id) },
            { icon: "export", label: t("phone.sendToPc"), hint: t("phone.sendToPcHint"), onSelect: () => onSend(menuFor) },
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
      {themeOpen && (
        <ActionSheet
          title={t("settings.themeLabel")}
          onClose={() => setThemeOpen(false)}
          actions={THEME_CHOICES.map((c) => ({
            icon: THEME_ICON[c],
            label: t(`theme.${c}`),
            hint: c === "system" ? t("settings.themeSystem") : undefined,
            checked: theme === c,
            onSelect: () => chooseTheme(c),
          }))}
        />
      )}
      {adding === "choose" && (
        <ActionSheet
          title={t("phone.addTrip")}
          onClose={() => setAdding(undefined)}
          actions={[
            { icon: "plus", label: t("home.newTrip"), onSelect: () => setAdding("new") },
            { icon: "import", label: t("phone.importTrip"), hint: t("phone.importNote"), onSelect: onImport },
          ]}
        />
      )}
      {adding === "new" && (
        <Modal title={t("home.newTrip")} onClose={() => setAdding(undefined)}>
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
