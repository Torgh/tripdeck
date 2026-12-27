"use client";

import { useEffect, useMemo, useState } from "react";
import { postJSON } from "@/lib/api";
import { MAX_REGIONS, regionLabels, regionsOf, tripMonths, type MonthClimate, type Region } from "@/lib/climate";
import { haversineM, type DestinationArea } from "@/lib/geo";
import { LOCALE } from "@/lib/i18n";
import { lookUpDestination } from "@/lib/useDestination";
import type { LatLng, Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { Modal, Spinner } from "./Modal";

/**
 * The typical weather month by month in each region of the trip (Open-Meteo, the last ten years), to
 * pick when to go – or, for a dated trip, to see what its months are like (they are highlighted).
 */
export function ClimateDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const placed = useMemo(() => regionsOf(trip), [trip]);
  // Before the first card, when one is still choosing when to go, the destination says where – unless it
  // is a whole country, whose middle says nothing about its towns: then one names them.
  const destination = placed.length ? "" : trip.destination.trim();
  const [towns, setTowns] = useState<{ name: string; at: LatLng }[]>([]);
  const [town, setTown] = useState("");
  const [looking, setLooking] = useState(destination.length >= 2);
  const [unknown, setUnknown] = useState<string>();
  useEffect(() => {
    if (destination.length < 2) return;
    let live = true;
    lookUpDestination(destination)
      .catch(() => null)
      .then((area) => {
        if (!live) return;
        if (area && !isLarge(area)) setTowns([{ name: destination, at: area }]);
        setLooking(false);
      });
    return () => {
      live = false;
    };
  }, [destination]);
  const addTown = async () => {
    const name = town.trim();
    if (name.length < 2 || looking) return;
    setLooking(true);
    setUnknown(undefined);
    // "Hanoi, Vietnam": the one in the country the trip goes to, when there is one.
    const at =
      (await lookUpDestination(`${name}, ${destination}`).catch(() => null)) ?? (await lookUpDestination(name).catch(() => null));
    if (at) {
      setTowns((now) => [...now.filter((x) => x.name !== name), { name, at }].slice(-MAX_REGIONS));
      setTown("");
    } else setUnknown(name);
    setLooking(false);
  };
  const regions = useMemo<Region[]>(
    () => (placed.length ? placed : towns.map(({ at }) => ({ center: { lat: Math.round(at.lat * 4) / 4, lng: Math.round(at.lng * 4) / 4 }, items: [] }))),
    [placed, towns],
  );
  const labels = placed.length ? regionLabels(trip, regions) : towns.map((x) => x.name);
  const months = useMemo(() => new Set(tripMonths(trip)), [trip]);
  const centers = JSON.stringify(regions.map((r) => r.center));
  const [result, setResult] = useState<{ key: string; climates?: MonthClimate[][]; error?: string }>();

  useEffect(() => {
    const points = JSON.parse(centers) as LatLng[];
    if (!points.length) return;
    const controller = new AbortController();
    postJSON<{ climates: MonthClimate[][] }>("/api/climate", { points }, controller.signal)
      .then(({ climates }) => setResult({ key: centers, climates }))
      .catch((err: Error) => {
        if (!controller.signal.aborted) setResult({ key: centers, error: err.message });
      });
    return () => controller.abort();
  }, [centers]);

  const current = result?.key === centers ? result : undefined;
  const monthName = (m: number) =>
    new Date(Date.UTC(2001, m - 1, 1)).toLocaleDateString(LOCALE[lang], { month: "short", timeZone: "UTC" });

  return (
    <Modal title={t("climate.title")} onClose={onClose} wide>
      {!placed.length && (
        <form
          className="stack"
          style={{ gap: 6 }}
          onSubmit={(e) => {
            e.preventDefault();
            void addTown();
          }}
        >
          <label>
            {t("climate.town")}
            <span className="row">
              <input className="grow" value={town} maxLength={100} enterKeyHint="search" onChange={(e) => setTown(e.target.value)} />
              <button className="btn" disabled={looking || town.trim().length < 2}>
                {looking ? <Spinner /> : t("climate.show")}
              </button>
            </span>
          </label>
          {unknown && <span className="error small" role="alert">{t("climate.unknownTown", { name: unknown })}</span>}
        </form>
      )}
      {!regions.length ? (
        placed.length || looking ? null : <p className="muted">{t("climate.noPlaces")}</p>
      ) : current?.error ? (
        <p className="error" role="alert">{current.error}</p>
      ) : !current?.climates ? (
        <p className="muted">
          <Spinner /> {t("climate.loading")}
        </p>
      ) : (
        <div className="climate">
          <table>
            <thead>
              <tr>
                <th />
                {regions.map((r, i) => (
                  <th key={i} title={r.items.map((item) => item.title).join(", ")}>
                    {labels[i]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 12 }, (_, m) => (
                <tr key={m} className={months.has(m + 1) ? "trip-month" : undefined}>
                  <th>{monthName(m + 1)}</th>
                  {current.climates!.map((c, i) => {
                    const month = c[m];
                    return (
                      <td key={i} className={rainClass(month.rainDays)}>
                        <b>{month.highC}°</b>
                        <span className="muted">/{month.lowC}°</span>
                        <div className="small">💧 {t("climate.rainDays", { n: month.rainDays })}</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {current?.climates && (
        <p className="climate-key small">
          <span><i className="damp" /> {t("climate.damp")}</span>
          <span><i className="wet" /> {t("climate.wet")}</span>
          {months.size > 0 && <span><i className="trip-month" /> {t("climate.tripMonths")}</span>}
        </p>
      )}
      <p className="muted small">
        {!months.size && trip.timing ? t("climate.timing", { timing: trip.timing }) : ""}{" "}
        {t("climate.source")}
      </p>
    </Modal>
  );
}

/** Bigger than this from corner to corner, a destination has more than one climate. */
const LARGE_M = 600_000;

function isLarge({ box }: DestinationArea): boolean {
  return !!box && haversineM({ lat: box[0], lng: box[1] }, { lat: box[2], lng: box[3] }) > LARGE_M;
}

/** Dry, some rain, or the rainy season, for the cell's background. */
function rainClass(rainDays: number): string {
  return rainDays >= 15 ? "wet" : rainDays >= 8 ? "damp" : "dry";
}
