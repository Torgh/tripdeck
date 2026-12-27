"use client";

import { useEffect, useRef, useState } from "react";
import { hasServer, postJSON } from "@/lib/api";
import { haversineM, parseCoordinates, type SearchBias } from "@/lib/geo";
import type { LatLng } from "@/lib/types";
import type { PlaceResult } from "@/lib/server/google";
import { formatDecimal } from "@/lib/time";
import { useLang, useT } from "@/lib/useLang";
import { Spinner } from "./Modal";

/** Suggestions wait for a pause in typing, so a word is one question and not eight. */
const SUGGEST_AFTER_MS = 350;
const SUGGEST_FROM = 3;
/** Later than this they are given up on, though they still show if they come. */
const SUGGEST_LATE_MS = 6000;
/** A search result this close to a picked suggestion is the same place, with more known about it. */
const SAME_PLACE_M = 250;

/** Place search with suggestions while typing, plus pasting a Google Maps link or "lat, lng". */
export function PlaceSearch({
  bias,
  onPick,
  onCoordinates,
  onText,
  anywhere,
  placeholder,
  initialQuery = "",
}: {
  bias?: SearchBias;
  onPick: (place: PlaceResult) => void;
  onCoordinates: (point: LatLng) => void;
  /** What is typed and not picked; empty for links and coordinates. */
  onText?: (text: string) => void;
  /** Suggest places far from the trip too: a journey starts at home. */
  anywhere?: boolean;
  placeholder?: string;
  /** Filled in to start with; the user presses Search. */
  initialQuery?: string;
}) {
  const t = useT();
  const lang = useLang();
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<PlaceResult[]>([]);
  /** The results are quick suggestions, not yet the full search's. */
  const [suggested, setSuggested] = useState(false);
  /** Nothing to suggest around the trip: the full search looks further. */
  const [noneNear, setNoneNear] = useState(false);
  /** The suggestions did not come: say so, or it looks like there are none. */
  const [suggestFailed, setSuggestFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const waiting = useRef<{ timer?: ReturnType<typeof setTimeout>; ask?: AbortController }>({});
  const coords = parseCoordinates(query);

  const stopSuggesting = () => {
    clearTimeout(waiting.current.timer);
    waiting.current.ask?.abort();
  };
  useEffect(() => stopSuggesting, []);

  const isLink = (text: string) => /^https?:\/\//i.test(text.trim());
  const type = (text: string) => {
    setQuery(text);
    setError(undefined);
    setNoneNear(false);
    setSuggestFailed(false);
    onText?.(isLink(text) || parseCoordinates(text) ? "" : text.trim());
    stopSuggesting();
    if (text.trim().length < SUGGEST_FROM || isLink(text) || parseCoordinates(text)) {
      setResults([]);
      return;
    }
    waiting.current.timer = setTimeout(async () => {
      const ask = new AbortController();
      waiting.current.ask = ask;
      const late = setTimeout(() => !ask.signal.aborted && setSuggestFailed(true), SUGGEST_LATE_MS);
      try {
        const { places } = await postJSON<{ places: PlaceResult[] }>("/api/places/suggest", { query: text.trim().slice(0, 200), bias, lang, anywhere }, ask.signal);
        if (ask.signal.aborted) return;
        setSuggestFailed(false);
        setSuggested(true);
        setResults(places);
        setNoneNear(!anywhere && !places.length);
      } catch {
        if (ask.signal.aborted) return;
        setResults([]);
        setSuggestFailed(true);
      } finally {
        clearTimeout(late);
      }
    }, SUGGEST_AFTER_MS);
  };

  const search = async () => {
    if (query.trim().length < 2) return;
    stopSuggesting();
    setLoading(true);
    setError(undefined);
    setNoneNear(false);
    setSuggestFailed(false);
    try {
      const { places } = await postJSON<{ places: PlaceResult[] }>("/api/places/search", { query, bias, lang });
      setSuggested(false);
      setResults(places);
      if (!places.length) setError(t(isLink(query) ? "placeSearch.badLink" : "placeSearch.none"));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const done = () => {
    stopSuggesting();
    setResults([]);
    setNoneNear(false);
    setSuggestFailed(false);
    setQuery("");
    onText?.("");
  };
  const pick = async (place: PlaceResult) => {
    if (!suggested) {
      onPick(place);
      done();
      return;
    }
    // A suggestion has a name and a spot; the full search adds opening hours and the rating.
    stopSuggesting();
    setLoading(true);
    const near = { lat: place.lat, lng: place.lng };
    const full = await postJSON<{ places: PlaceResult[] }>("/api/places/search", {
      query: [place.name, place.address].filter(Boolean).join(", ").slice(0, 200),
      bias: near,
      lang,
    })
      .then(({ places }) => places.find((p) => haversineM(p, near) <= SAME_PLACE_M && !p.placeId.startsWith("wiki:")))
      .catch(() => undefined);
    setLoading(false);
    // Under the name that was picked, not the one Google has for it.
    onPick(full ? { ...full, name: place.name } : place);
    done();
  };

  /** Arrow keys walk from the field through the results and back. */
  const onArrow = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const buttons = [...(list.current?.querySelectorAll("button") ?? [])];
    const at = buttons.indexOf(e.target as HTMLButtonElement);
    const next = buttons[at + (e.key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  return (
    <div className="stack" style={{ gap: 6 }} onKeyDown={onArrow}>
      <div className="row">
        <input
          value={query}
          placeholder={placeholder ?? t("placeSearch.placeholder")}
          aria-label={placeholder ?? t("placeSearch.placeholder")}
          // The phone keyboard's key then searches instead of jumping to the next field.
          enterKeyHint="search"
          autoComplete="off"
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              // On the phone the keyboard would cover the results.
              if (!hasServer()) e.currentTarget.blur();
              void search();
            }
          }}
        />
        <button type="button" className="btn" onClick={search} disabled={loading}>
          {loading ? <Spinner /> : t("placeSearch.search")}
        </button>
      </div>
      {coords && (
        <button
          type="button"
          className="result"
          onClick={() => {
            onCoordinates(coords);
            done();
          }}
        >
          {t("placeSearch.useCoords", { lat: coords.lat.toFixed(5), lng: coords.lng.toFixed(5) })}
        </button>
      )}
      {error && (
        <div className="small muted" role="alert">
          {error}
        </div>
      )}
      {suggestFailed && (
        <div className="small muted" role="status">
          {t("placeSearch.suggestFailed")}
        </div>
      )}
      {noneNear && (
        <div className="small muted" role="status">
          {t("placeSearch.noneNear")}
        </div>
      )}
      {results.length > 0 && (
        <div className="results" ref={list}>
          {results.map((p, i) => (
            <button type="button" key={`${p.placeId}|${i}`} className="result" disabled={loading} onClick={() => void pick(p)}>
              <strong>{p.name}</strong>
              {p.rating ? ` · ★ ${formatDecimal(p.rating, lang)} (${p.userRatingCount ?? 0})` : ""}
              <div className="small muted">{p.address}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
