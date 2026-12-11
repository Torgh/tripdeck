"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { useT } from "@/lib/useLang";

const STORAGE_KEY = "tripdeck.mapWidth";
const HIDDEN_KEY = "tripdeck.mapHidden";
/** Dragging the map narrower than this hides it. */
const HIDE_PX = 160;
const DEFAULT_PCT = 38;
const MIN_PCT = 20;
const MAX_PCT = 75;

const clamp = (pct: number) => Math.min(MAX_PCT, Math.max(MIN_PCT, pct));

/** Map pane width as a percentage of the workspace, and whether it is hidden, remembered in this browser. */
export function useMapWidth() {
  const [pct, setPct] = useState(DEFAULT_PCT);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_KEY));
      // Read after hydration, not in useState(), so the server and first client render match.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved) setPct(clamp(saved));
      if (localStorage.getItem(HIDDEN_KEY) === "1") setHidden(true);
    } catch {}
  }, []);

  const hide = (next: boolean) => {
    setHidden(next);
    try {
      if (next) localStorage.setItem(HIDDEN_KEY, "1");
      else localStorage.removeItem(HIDDEN_KEY);
    } catch {}
  };

  const save = (next: number) => {
    try {
      localStorage.setItem(STORAGE_KEY, String(Math.round(next * 10) / 10));
    } catch {}
  };

  return {
    pct,
    setPct: (next: number) => setPct(clamp(next)),
    save,
    hidden,
    hide,
    style: { "--map-w": `${pct}%` } as CSSProperties,
  };
}

/**
 * Draggable divider between the board and the map. Dragging the map narrower than HIDE_PX, or a
 * double-click, hides the map; "Show map" (MapShowButton) brings it back at its last width.
 */
export function Splitter({ pct, setPct, save, hide }: Pick<ReturnType<typeof useMapWidth>, "pct" | "setPct" | "save" | "hide">) {
  const t = useT();
  const [dragging, setDragging] = useState(false);
  const [hiding, setHiding] = useState(false);
  const startPct = useRef(pct);
  const pxAt = (e: PointerEvent<HTMLDivElement>) => e.currentTarget.parentElement!.getBoundingClientRect().right - e.clientX;

  const pctAt = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.parentElement!.getBoundingClientRect();
    return clamp(((rect.right - e.clientX) / rect.width) * 100);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    startPct.current = pct;
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setHiding(pxAt(e) < HIDE_PX);
    setPct(pctAt(e));
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    setHiding(false);
    if (pxAt(e) < HIDE_PX) {
      // Hidden, it comes back at the width it had before this drag.
      setPct(startPct.current);
      hide(true);
    } else save(pctAt(e));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 2;
    const next = e.key === "ArrowLeft" ? pct + step : e.key === "ArrowRight" ? pct - step : null;
    if (next === null) return;
    e.preventDefault();
    setPct(next);
    save(clamp(next));
  };

  return (
    <div
      className={`splitter${dragging ? " dragging" : ""}${hiding ? " hiding" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={t("map.resize")}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={MIN_PCT}
      aria-valuemax={MAX_PCT}
      tabIndex={0}
      title={t("map.resizeHint")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => hide(true)}
      onKeyDown={onKeyDown}
    />
  );
}

/** In place of the hidden map: a narrow strip that brings it back. */
export function MapShowButton({ onShow }: { onShow: () => void }) {
  const t = useT();
  return (
    <button className="map-show" onClick={onShow}>
      <span>{t("map.show")}</span>
    </button>
  );
}
