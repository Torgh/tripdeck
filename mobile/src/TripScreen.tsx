import { Icon } from "@/components/Icon";
import { daySummary } from "@/lib/dayRail";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { computeClockNotes, mergeIssues } from "@/lib/clock";
import { computeDiveWarnings } from "@/lib/diveSafety";
import { entryActions } from "@/lib/entry";
import { defaultDayIndex, todayIndex, tripDayDate } from "@/lib/itinerary";
import { buildLayers, type Marker } from "@/lib/mapLayers";
import { formatMoney, ratesUrl, toRates, type Budget, type Rates } from "@/lib/money";
import { rentalsOf } from "@/lib/rentals";
import { nightsOf } from "@/lib/stays";
import { formatDuration, formatHm } from "@/lib/time";
import { computeTripTimeline } from "@/lib/timeline";
import { itemIcon, type Trip } from "@/lib/types";
import { LOCALE, translate } from "@/lib/i18n";
import { readLang, useLang, useT } from "@/lib/useLang";
import { useTripBudgetFrom } from "@/lib/useRates";
import { BudgetView } from "./BudgetView";
import { AttachContext, useAttachments } from "./attachments";
import { AttachmentSheet } from "./AttachmentSheet";
import { EntryView } from "./EntryView";
import { remindersOf } from "./notify";
import { RemindersView } from "./RemindersView";
import { DayView, IdeasView } from "./DayView";

// The map library is big; load it only once a trip is open so the trip list starts instantly.
const MapView = lazy(() => import("./MapView").then((m) => ({ default: m.MapView })));

const IDEAS_TAB = -1;
const BUDGET_TAB = -2;
const ENTRY_TAB = -3;
const REMINDERS_TAB = -4;

/** The phone has no TripDeck server: it asks frankfurter.dev directly. */
async function fetchRates(base: string): Promise<Rates> {
  const res = await fetch(ratesUrl(base));
  if (!res.ok) throw new Error(translate(readLang(), "phone.ratesUnavailable", { status: res.status }));
  return toRates((await res.json()) as Rates);
}

/**
 * Open: the map above the plan (beside it, held sideways). Collapsed: a "Show map" bar. Full: the
 * whole screen. Upright the plan comes first, so the map starts collapsed; sideways it has room
 * beside the plan and starts open. Each way keeps its own choice.
 */
type MapMode = "open" | "collapsed" | "full";
const MAP_MODE_KEY = "tripdeck.mapMode";
const mapModeKey = (landscape: boolean) => (landscape ? `${MAP_MODE_KEY}.sideways` : `${MAP_MODE_KEY}.upright`);

function savedMapMode(landscape: boolean): MapMode {
  try {
    const saved = localStorage.getItem(mapModeKey(landscape));
    if (saved === "open" || saved === "collapsed") return saved;
  } catch {
    // private storage unavailable
  }
  return landscape ? "open" : "collapsed";
}
/** Horizontal swipe distance that flips to the next / previous day. */
const SWIPE_PX = 60;

/** Turning the device reshapes the map pane (sideways it moves beside the plan), so the map frames its stops again. */
const LANDSCAPE = "(orientation: landscape)";
function subscribeOrientation(onChange: () => void) {
  const query = matchMedia(LANDSCAPE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const isLandscape = () => matchMedia(LANDSCAPE).matches;

interface Props {
  trip: Trip;
  now: Date;
  /** The day to open on (a tapped reminder's); otherwise today or the first day. */
  day?: number;
  onBack: () => void;
}

export function TripScreen({ trip, now, day, onBack }: Props) {
  const t = useT();
  const lang = useLang();
  const [picked, setSelected] = useState(() => day ?? defaultDayIndex(trip, now));
  // A re-imported trip can be shorter than the day that was open.
  const selected = picked < 0 ? picked : Math.min(picked, trip.days.length - 1);
  const today = todayIndex(trip, now);

  const timelines = useMemo(() => computeTripTimeline(trip, lang), [trip, lang]);
  const warnings = useMemo(
    () => mergeIssues(computeDiveWarnings(trip, timelines, lang), computeClockNotes(trip, timelines, lang)),
    [trip, timelines, lang],
  );
  const nights = useMemo(() => nightsOf(trip), [trip]);
  const rentals = useMemo(() => rentalsOf(trip, lang), [trip, lang]);
  const budget = useTripBudgetFrom(trip, fetchRates);
  const hasBudget = !!budget && (budget.lines.length > 0 || !!budget.limit || budget.noCurrency.length > 0);

  // Keep the selected day's chip in view.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>("[aria-current=true]")?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [selected]);

  const content = useRef<HTMLElement>(null);
  const [highlightId, setHighlightId] = useState<string>();
  const select = (i: number) => {
    setSelected(i);
    setHighlightId(undefined);
    content.current?.scrollTo({ top: 0 });
  };

  const landscape = useSyncExternalStore(subscribeOrientation, isLandscape);
  const [modes, setModes] = useState(() => ({ upright: savedMapMode(false), sideways: savedMapMode(true) }));
  const [fullMap, setFullMap] = useState(false);
  const mapMode: MapMode = fullMap ? "full" : landscape ? modes.sideways : modes.upright;
  const setMapMode = (mode: MapMode) => {
    // Full screen is a moment, not a preference.
    setFullMap(mode === "full");
    if (mode === "full") return;
    setModes((m) => (landscape ? { ...m, sideways: mode } : { ...m, upright: mode }));
    try {
      localStorage.setItem(mapModeKey(landscape), mode);
    } catch {
      // private storage unavailable: the choice just isn't remembered
    }
  };
  const dayId = selected < 0 ? null : trip.days[selected].id;
  const layers = useMemo(
    () => (dayId ? buildLayers(trip, dayId) : buildLayers(trip, null, new Set(trip.ideas))),
    [trip, dayId],
  );
  const hasMap = selected >= IDEAS_TAB && layers.markers.length > 0;
  const stops = layers.markers.filter((m) => !m.stop && m.label !== "🏨").length;
  const mapSummary = [
    t("phone.mapSummary", { n: stops }),
    selected >= 0 && timelines[selected].travelMin > 0 && t("phoneDay.onTheRoad", { duration: formatDuration(timelines[selected].travelMin, lang) }),
  ]
    .filter(Boolean)
    .join(" · ");
  // Today: the first card not over yet, by the phone's clock (it is where the trip is).
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nextId =
    selected >= 0 && selected === today ? timelines[selected].entries.find((e) => e.end > nowMin)?.itemId : undefined;
  // Today is over (in the evening): tomorrow's first card, so you know when to set off.
  const tomorrow =
    selected >= 0 && selected === today && !nextId && selected < trip.days.length - 1
      ? timelines[selected + 1].entries[0]
      : undefined;
  const entryTodo = useMemo(() => entryActions(trip).length, [trip]);
  const reminders = useMemo(() => remindersOf(trip, lang, now), [trip, lang, now]);
  const { byItem: attachments, reload: reloadAttachments } = useAttachments(trip.id);
  const [attachFor, setAttachFor] = useState<string>();
  const attach = useMemo(
    () => ({ count: (itemId: string) => attachments.get(itemId)?.length ?? 0, open: setAttachFor }),
    [attachments],
  );

  // Android back closes the full-screen map before leaving the trip (App listens for "app-back").
  useEffect(() => {
    if (mapMode !== "full") return;
    const onBack = (e: Event) => {
      e.preventDefault();
      setFullMap(false);
    };
    window.addEventListener("app-back", onBack);
    return () => window.removeEventListener("app-back", onBack);
  }, [mapMode]);

  const showInPlan = (itemId: string) => {
    setHighlightId(itemId);
    document.getElementById(`card-${itemId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  /** The pin last tapped on the map; a tour stop names itself, not just its tour. */
  const [tapped, setTapped] = useState<Marker>();
  const onPinTap = (m: Marker) => {
    setTapped(m);
    if (mapMode === "full") setHighlightId(m.item.id);
    else showInPlan(m.item.id);
  };
  const pinned = highlightId ? trip.items[highlightId] : undefined;
  const pinnedStop = tapped?.item.id === highlightId ? tapped?.stopName : undefined;
  const pinnedEntry =
    pinned && selected >= 0 ? timelines[selected].entries.find((e) => e.itemId === pinned.id) : undefined;

  const touch = useRef<{ x: number; y: number } | null>(null);
  const last = trip.days.length - 1;
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start || selected < 0) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0 && selected < last) select(selected + 1);
    if (dx > 0 && selected > 0) select(selected - 1);
  };

  return (
    // The map's state is on the screen: held sideways, an open map moves beside the plan (app.css).
    <AttachContext.Provider value={attach}>
      <div className={`screen${hasMap ? ` map-${mapMode}` : ""}`}>
        <header className="appbar">
          <button className="icon-btn" aria-label={t("common.allTrips")} onClick={onBack}>
            ←
          </button>
          <div className="appbar-title">
            <h1>{trip.name}</h1>
            <div className="muted small">{trip.destination}</div>
          </div>
          {today != null && selected !== today && (
            <button className="btn small today-btn" onClick={() => select(today)}>
              {t("phone.today")}
            </button>
          )}
          {/* In the bar, not at the end of the day strip, so they show whichever day is open. */}
          <div className="appbar-tabs">
            {hasBudget && (
              <button
                className="appbar-tab"
                aria-label={t("phone.budget")}
                aria-current={selected === BUDGET_TAB}
                onClick={() => select(BUDGET_TAB)}
              >
                <Icon name="wallet" />
                <span className="tab-label">{t("phone.budget")}</span>
              </button>
            )}
            <button
              className={`appbar-tab${entryTodo > 0 ? " todo" : ""}`}
              aria-label={entryTodo ? t("phone.entryTodo", { n: entryTodo }) : t("phone.entry")}
              aria-current={selected === ENTRY_TAB}
              onClick={() => select(ENTRY_TAB)}
            >
              <Icon name="passport" />
              <span className="tab-label">{t("phone.entryShort")}</span>
              {entryTodo > 0 && (
                <span className="appbar-count" aria-hidden>
                  {entryTodo}
                </span>
              )}
            </button>
            {trip.startDate && (
              <button
                className="appbar-tab"
                aria-label={reminders.length ? t("reminders.tabCount", { n: reminders.length }) : t("reminders.tab")}
                aria-current={selected === REMINDERS_TAB}
                onClick={() => select(REMINDERS_TAB)}
              >
                <Icon name="bell" />
                <span className="tab-label">{t("reminders.tab")}</span>
              </button>
            )}
          </div>
        </header>

        <div className="day-strip" ref={strip} role="tablist">
          {trip.days.map((day, i) => {
            const date = tripDayDate(trip, i);
            return (
              <button
                key={day.id}
                role="tab"
                aria-current={i === selected}
                className={`day-chip${i === today ? " today" : ""}`}
                onClick={() => select(i)}
              >
                {/* Without dates: "Day" over the day's number. */}
                <span className="chip-weekday">
                  {i === today
                    ? t("phone.today")
                    : date
                      ? date.toLocaleDateString(LOCALE[lang], { weekday: "short", timeZone: "UTC" })
                      : t("phone.dayChip")}
                </span>
                <span className="chip-date">{date ? date.getUTCDate() : i + 1}</span>
                {/* Only where there is room beside the plan (a tablet held sideways). */}
                <span className="chip-sum">{daySummary(trip, i, timelines[i], lang)}</span>
              </button>
            );
          })}
          {trip.ideas.length > 0 && (
            <button
              role="tab"
              aria-current={selected === IDEAS_TAB}
              className="day-chip ideas"
              onClick={() => select(IDEAS_TAB)}
            >
              <span className="chip-weekday">{t("common.ideas")}</span>
              <span className="chip-date">{trip.ideas.length}</span>
            </button>
          )}
        </div>

        {hasMap && (
          <section className={`map-pane ${mapMode}`} aria-label={t("phone.mapOfDay")}>
            <div className="map-frame">
              <Suspense fallback={<div className="map" />}>
                <MapView layers={layers} fitKey={`${selected}|${mapMode}|${landscape}`} highlightId={highlightId} onPinTap={onPinTap} />
              </Suspense>
            </div>
            {mapMode === "full" && pinned && (
              <button
                className="map-pick"
                onClick={() => {
                  setMapMode("open");
                  // Let the list come back before scrolling to the card.
                  requestAnimationFrame(() => showInPlan(pinned.id));
                }}
              >
                <span aria-hidden>{pinnedStop ? "🗺️" : itemIcon(pinned)}</span>
                <span className="map-pick-title">
                  {pinnedStop ?? pinned.title}
                  {pinnedStop && <span className="muted small">{pinned.title}</span>}
                </span>
                {pinnedEntry && <span className="muted small">{formatHm(pinnedEntry.start)}</span>}
                <span className="muted small">{t("phone.showInPlan")}</span>
              </button>
            )}
            {mapMode === "collapsed" && (
              <button className="map-show" onClick={() => setMapMode("open")}>
                <Icon name="map" size={20} />
                <span className="grow">
                  <strong>{t("phone.showMap")}</strong>
                  <span className="muted small">{mapSummary}</span>
                </span>
                <Icon name="chevron" size={18} />
              </button>
            )}
            <div className="map-bar">
              {mapMode === "open" && (
                <button className="map-btn" onClick={() => setMapMode("collapsed")}>
                  {t("phone.hideMap")}
                </button>
              )}
              {mapMode !== "collapsed" && (
                <button className="map-btn" onClick={() => setMapMode(mapMode === "full" ? "open" : "full")}>
                  {t(mapMode === "full" ? "phone.closeMap" : "phone.fullScreen")}
                </button>
              )}
            </div>
          </section>
        )}

        <main
          className="content"
          ref={content}
          onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
          onTouchEnd={onTouchEnd}
        >
          {selected === REMINDERS_TAB ? (
            <RemindersView reminders={reminders} onDay={select} />
          ) : selected === ENTRY_TAB ? (
            <EntryView trip={trip} entry={trip.entry} />
          ) : selected === BUDGET_TAB && budget ? (
            <BudgetView trip={trip} budget={budget} onDay={select} />
          ) : selected === IDEAS_TAB ? (
            <IdeasView trip={trip} highlightId={highlightId} onSelect={setHighlightId} />
          ) : (
            <DayView
              key={selected}
              trip={trip}
              timeline={timelines[selected]}
              warnings={warnings}
              night={nights[selected]}
              rentals={rentals[selected]}
              isToday={selected === today}
              nextId={nextId}
              tomorrow={tomorrow}
              onTomorrow={() => select(selected + 1)}
              highlightId={highlightId}
              onSelect={setHighlightId}
              spent={budget?.byDay[selected] ? formatMoney(budget.byDay[selected], budget.currency) : undefined}
              cash={cashOn(budget, selected)}
            />
          )}
        </main>
        {attachFor && trip.items[attachFor] && (
          <AttachmentSheet
            tripId={trip.id}
            item={trip.items[attachFor]}
            attachments={attachments.get(attachFor) ?? []}
            onChanged={reloadAttachments}
            onClose={() => setAttachFor(undefined)}
          />
        )}
      </div>
    </AttachContext.Provider>
  );
}

/** The cash-only payments on site on day `dayIndex`, one amount per currency: "MXN 600 · THB 300". */
function cashOn(budget: Budget | undefined, dayIndex: number): string | undefined {
  const amounts = (budget?.cash ?? []).flatMap((need) =>
    need.byDay.filter((d) => d.dayIndex === dayIndex).map((d) => formatMoney(d.amount, need.currency)),
  );
  return amounts.length ? amounts.join(" · ") : undefined;
}
