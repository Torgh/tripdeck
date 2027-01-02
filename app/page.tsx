"use client";

import { errorText } from "@/lib/errorText";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import { NewTripForm } from "@/components/NewTripForm";
import { RemovedTripToast } from "@/components/RemovedTripToast";
import { TripThumb } from "@/components/TripThumb";
import { SyncBadge } from "@/components/SyncAgent";
import { AppVersion } from "@/components/AppVersion";
import { SOURCE_URL } from "@/lib/about";
import { demoTrip } from "@/lib/demo";
import { useHydrated } from "@/lib/hooks";
import { groupTrips, nextTripId, shortTripDates, tripCountdown } from "@/lib/itinerary";
import { importOnPc } from "@/lib/roundTrip";
import { useStore } from "@/lib/store";
import type { Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";

export default function Home() {
  const hydrated = useHydrated();
  const lang = useLang();
  const t = useT();
  const trips = useStore((s) => s.trips);
  const saveTrip = useStore((s) => s.saveTrip);
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  /** Something was entered in the new trip: closing it asks first. */
  const [typed, setTyped] = useState(false);
  const demo = useMemo(() => demoTrip(), []);
  const [error, setError] = useState<string>();

  const open = (id: string) => router.push(`/trip?id=${id}`);
  const loadDemo = () => {
    const t = demoTrip();
    saveTrip(t);
    open(t.id);
  };

  const importFile = async (file: File) => {
    try {
      const trip = importOnPc(JSON.parse(await file.text()), useStore.getState().trips);
      saveTrip(trip);
      open(trip.id);
    } catch (err) {
      setError(errorText(err instanceof SyntaxError ? { code: "notATrip" } : (err as Error)));
    }
  };

  // Trips only show once hydrated, so "now" is the browser's, never the server's.
  const now = new Date();
  const list = Object.values(trips);
  const next = nextTripId(list, now);
  const groups = groupTrips(list, now);
  const sections = (
    [
      { title: "phone.underWay", trips: groups.current },
      { title: "phone.comingUp", trips: groups.coming },
      { title: "phone.earlier", trips: groups.earlier },
    ] as const
  ).filter((s) => s.trips.length > 0);
  const toNewTrip = () => {
    setTyped(false);
    setAdding(true);
  };
  const tile = (trip: Trip) => {
    const countdown = tripCountdown(trip, now, lang);
    const tone = countdown.phase === "ended" ? " ended" : trip.id === next ? " next" : "";
    return (
      <div key={trip.id} className="trip-deck">
        <Link href={`/trip?id=${trip.id}`} className="card trip-tile">
          <TripThumb trip={trip} />
          <span className="trip-text">
            <strong>{trip.name}</strong>
            <span className="muted small">
              {trip.destination} · <span className="nowrap">{shortTripDates(trip, lang)}</span>
            </span>
            <span className="small">
              {trip.days.length > 0 && `${t("home.days", { n: trip.days.length })} · `}
              {t("home.places", { n: Object.keys(trip.items).length })}
            </span>
          </span>
          <span className={`countdown${tone}`}>
            <b>{countdown.value}</b>
            <span>{countdown.label}</span>
          </span>
        </Link>
      </div>
    );
  };

  return (
    <main className="home">
      <header>
        {/* A small static SVG: next/image would not optimise it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.svg" alt="" />
        <div className="grow">
          <h1>TripDeck</h1>
          <div className="muted">{t("home.tagline")}</div>
        </div>
        <SyncBadge />
        <Link href="/settings" className="btn" title={t("home.settingsTitle")}>
          <Icon name="gear" />
          {t("home.settings")}
        </Link>
      </header>

      <section>
        <div className="row">
          <h2 className="grow">{t("home.yourTrips")}</h2>
          {hydrated && list.length > 0 && (
            <button className="btn primary" onClick={toNewTrip}>
              <Icon name="plus" size={15} />
              {t("home.newTrip")}
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])}
          />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {!hydrated ? (
          <p className="muted">{t("common.loading")}</p>
        ) : list.length === 0 ? (
          // An empty deck: a slot for the first trip, and the demo as a real trip tile.
          <div className="trip-list">
            <button className="first-slot" onClick={toNewTrip}>
              <span className="first-plus" aria-hidden>
                +
              </span>
              <span className="trip-text">
                <strong>{t("home.firstSlot")}</strong>
                <span className="muted small">{t("home.firstSlotHint")}</span>
              </span>
            </button>
            <div className="trip-deck">
              <button className="card trip-tile" onClick={loadDemo}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/trip-thumb.svg" alt="" className="trip-thumb" />
                <span className="trip-text">
                  <strong>{demo.name}</strong>
                  <span className="muted small">{t("home.demoMeta", { days: t("home.days", { n: demo.days.length }) })}</span>
                </span>
                <span className="try">{t("home.try")}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="trip-list">
            {sections.map(({ title, trips }) => (
              <Fragment key={title}>
                {sections.length > 1 && <h3 className="list-group">{t(title)}</h3>}
                {trips.map(tile)}
              </Fragment>
            ))}
          </div>
        )}
        {/* Under the trips, as on the phone; an empty list has the demo as a tile already. */}
        {hydrated && (
          <div className="home-actions">
            <button className="btn big" onClick={() => fileRef.current?.click()}>
              <Icon name="import" />
              {t("home.importFile")}
            </button>
            {list.length > 0 && (
              <button className="btn big" onClick={loadDemo}>
                <Icon name="map" />
                {t("home.loadDemo")}
              </button>
            )}
          </div>
        )}
        {list.length > 0 && <p className="muted small home-note">{t("home.importNote")}</p>}
      </section>

      {adding && (
        <Modal title={t("home.newTrip")} unsaved={typed} onClose={() => setAdding(false)}>
          <div onChange={() => setTyped(true)}>
            <NewTripForm
              autoFocus
              note={t("home.syncNote")}
              onCreate={(trip) => {
                saveTrip(trip);
                open(trip.id);
              }}
            />
          </div>
        </Modal>
      )}

      {hydrated && <RemovedTripToast />}

      <footer className="small muted" style={{ marginTop: 24, textAlign: "center" }}>
        {t("home.footer")}{" "}
        <a href={SOURCE_URL} target="_blank" rel="noreferrer">
          {t("home.sourceCode")}
        </a>
        <div>
          <AppVersion />
        </div>
      </footer>
    </main>
  );
}
