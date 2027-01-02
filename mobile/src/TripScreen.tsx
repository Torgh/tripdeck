import { Icon } from "@/components/Icon";
import { UndoToast } from "@/components/UndoToast";
import { daySummary, dayWarnings } from "@/lib/dayRail";
import { download, fileBase } from "@/lib/download";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { computeClockNotes, mergeIssues } from "@/lib/clock";
import { computeDiveWarnings } from "@/lib/diveSafety";
import { entryActions } from "@/lib/entry";
import { useElevations, useRouteLegs, useTimeZones, useTripBudget } from "@/lib/hooks";
import { tripCalendar } from "@/lib/ics";
import { ideasForFreeDays } from "@/lib/ideaFit";
import { defaultDayIndex, hasEnded, shortTripDates, todayIndex, tripDayDate, tripDayTitle } from "@/lib/itinerary";
import { buildLayers, type Marker } from "@/lib/mapLayers";
import { budgetLine, formatMoney, type Budget } from "@/lib/money";
import { rentalsOf } from "@/lib/rentals";
import { nightsOf } from "@/lib/stays";
import { useStore } from "@/lib/store";
import { formatDuration, formatHm } from "@/lib/time";
import { withoutIssues, computeTripTimeline } from "@/lib/timeline";
import { tripTodos } from "@/lib/todo";
import { containerOfItem, copyTrip } from "@/lib/tripOps";
import { IDEAS, itemIcon, type ContainerId, type Trip } from "@/lib/types";
import { undoable } from "@/lib/undo";
import { LOCALE, type Lang } from "@/lib/i18n";
import { useForecast } from "@/lib/useForecast";
import { useLang, useT } from "@/lib/useLang";
import { ActionSheet } from "./ActionSheet";
import { BudgetView } from "./BudgetView";
import { addAttachment, AttachContext, AttachmentError, useAttachments } from "./attachments";
import { scrollToCard } from "@/lib/scrollToCard";
import { AttachmentSheet } from "./AttachmentSheet";
import { EntryView } from "./EntryView";
import { dayFor, isSplitDay } from "@/lib/participants";
import { usePerson } from "@/lib/usePerson";
import { remindersOf } from "./notify";
import { RemindersView } from "./RemindersView";
import { DayView, IdeasView, type PlanActions } from "./DayView";
import type { Dialog } from "./TripDialogs";
import { useMapPacks } from "./offlineMap";
import { useOnline } from "./useOnline";
import { syncVouchers, useVoucherSyncFor } from "./voucherSync";
import { journalPhotosOf } from "@/lib/journal";
import { AfterTrip } from "@/components/AfterTrip";
import { JournalPrompt } from "@/components/JournalPrompt";

// The map library is big; load it only once a trip is open so the trip list starts instantly.
const MapView = lazy(() => import("./MapView").then((m) => ({ default: m.MapView })));
const TripDialogs = lazy(() => import("./TripDialogs").then((m) => ({ default: m.TripDialogs })));

export const IDEAS_TAB = -1;
const BUDGET_TAB = -2;
const ENTRY_TAB = -3;
const REMINDERS_TAB = -4;
/** What is left to do after the trip: where an ended one opens. */
const AFTER_TAB = -5;

/** Which menu is open: the trip's, the day's, a card's, or the days a card can be moved to. */
type Sheet = { kind: "trip" | "send" | "day" | "add" } | { kind: "card" | "move" | "copy"; itemId: string };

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
  /** Send the trip to the PC, as a file. */
  onSend: () => void;
  /** The dives to DiveDeck on this phone. */
  onSendDives: () => void;
  onDeleted: () => void;
  /** A copy of the trip was made: keep and open it. */
  onCopy: (copy: Trip) => void;
}

export function TripScreen({ trip, now, day, onBack, onSend, onSendDives, onDeleted, onCopy }: Props) {
  const t = useT();
  const lang = useLang();
  const [picked, setSelected] = useState(() => day ?? (hasEnded(trip, now) ? AFTER_TAB : defaultDayIndex(trip, now)));
  // A re-imported trip can be shorter than the day that was open.
  const ended = hasEnded(trip, now);
  // The dates can be moved while it is open.
  const selected = picked === AFTER_TAB && !ended ? 0 : picked < 0 ? picked : Math.min(picked, trip.days.length - 1);
  const today = todayIndex(trip, now);

  // After the trip there is nothing left to sort out.
  const timelines = useMemo(() => {
    const computed = computeTripTimeline(trip, lang);
    return ended ? withoutIssues(computed) : computed;
  }, [trip, lang, ended]);
  // Routes, heights and time zones for what was added or moved here, as on the desktop.
  useRouteLegs(trip, timelines);
  useElevations(trip);
  useTimeZones(trip);
  const warnings = useMemo(
    () => (ended ? new Map() : mergeIssues(computeDiveWarnings(trip, timelines, lang), computeClockNotes(trip, timelines, lang))),
    [trip, ended, timelines, lang],
  );
  const forecast = useForecast(trip, now);
  const nights = useMemo(() => nightsOf(trip), [trip]);
  const rentals = useMemo(() => rentalsOf(trip, lang), [trip, lang]);
  const budget = useTripBudget(trip);
  const freeDays = useMemo(() => new Map((ended ? [] : ideasForFreeDays(trip, timelines)).map((f) => [f.dayId, f])), [trip, ended, timelines]);
  const todos = useMemo(() => (ended ? [] : tripTodos(trip)), [trip, ended]);
  const warnList = useMemo(() => (ended ? [] : dayWarnings(trip, timelines, warnings)), [trip, ended, timelines, warnings]);
  const sortOut = todos.length + warnList.length;
  const [dialog, setDialog] = useState<Dialog>();
  const [sheet, setSheet] = useState<Sheet>();

  // Keep the selected day's chip in view.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>("[aria-current=true]")?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [selected]);
  // "Today" is a button in the bar only while its chip is scrolled out of the strip: the title needs the room.
  const [todayInView, setTodayInView] = useState(true);
  useEffect(() => {
    const chip = strip.current?.querySelector(".day-chip.today");
    if (!chip) return;
    const seen = new IntersectionObserver(([e]) => setTodayInView(e.isIntersecting), { root: strip.current, threshold: 0.6 });
    seen.observe(chip);
    return () => seen.disconnect();
  }, [today, trip.days.length]);

  const content = useRef<HTMLElement>(null);
  const [highlightId, setHighlightId] = useState<string>();
  /** The day to come back to from Budget, Entry or Reminders. */
  const planTab = useRef(selected);
  const select = (i: number) => {
    if (selected >= IDEAS_TAB) planTab.current = selected;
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
  /** Whose day is shown where the group splits up. */
  const person = usePerson(trip);
  const layers = useMemo(
    () => (dayId ? buildLayers(trip, dayId, undefined, person) : buildLayers(trip, null, new Set(trip.ideas))),
    [trip, dayId, person],
  );
  // A card added, moved away or given a place changes what the map has to show; their order does not.
  const pinsKey = layers.markers.map((m) => `${m.position.lat},${m.position.lng}`).sort().join(";");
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
    selected >= 0 && selected === today ? dayFor(timelines[selected], person).entries.find((e) => e.end > nowMin)?.itemId : undefined;
  // Today is over (in the evening): tomorrow's first card, so you know when to set off.
  const tomorrow =
    selected >= 0 && selected === today && !nextId && selected < trip.days.length - 1
      ? dayFor(timelines[selected + 1], person).entries[0]
      : undefined;
  const entryTodo = useMemo(() => (ended ? 0 : entryActions(trip).length), [trip, ended]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `person`: it asks who is picked itself
  const reminders = useMemo(() => remindersOf(trip, lang, now), [trip, lang, now, person]);
  const { byItem: attachments, reload: reloadAttachments } = useAttachments(trip.id);
  useVoucherSyncFor(trip.id);
  const online = useOnline();
  const mapKept = useMapPacks((s) => !!s.packs[trip.id]);
  const hasDives = Object.values(trip.items).some((i) => i.type === "dive");
  const hasPlaces = Object.values(trip.items).some((i) => i.location);
  const [attachFor, setAttachFor] = useState<string>();
  const attach = useMemo(
    () => ({ count: (itemId: string) => attachments.get(itemId)?.length ?? 0, open: setAttachFor }),
    [attachments, setAttachFor],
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

  // … and goes from Budget, Entry or Reminders back to the day, unless something open over them closes first.
  const besidePlan = [BUDGET_TAB, ENTRY_TAB, REMINDERS_TAB].includes(selected) && mapMode !== "full" && !dialog && !sheet;
  useEffect(() => {
    if (!besidePlan) return;
    const onBack = (e: Event) => {
      e.preventDefault();
      setSelected(planTab.current);
    };
    window.addEventListener("app-back", onBack);
    return () => window.removeEventListener("app-back", onBack);
  }, [besidePlan]);

  const showInPlan = (itemId: string) => {
    setHighlightId(itemId);
    scrollToCard(`card-${itemId}`);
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

  /** A voucher picked while its card was being written. */
  const addFile = async (tripId: string, itemId: string, file: File) => {
    try {
      await addAttachment(tripId, itemId, file);
    } catch (err) {
      throw new Error(t(`attachments.${err instanceof AttachmentError ? err.reason : "unreadable"}`));
    }
    reloadAttachments();
    void syncVouchers([tripId]);
  };

  /** The day (or Ideas) on screen: where a new card goes. */
  const container: ContainerId = dayId ?? IDEAS;
  const reveal = (itemId: string) => {
    const where = containerOfItem(trip, itemId);
    const i = trip.days.findIndex((d) => d.id === where);
    select(i < 0 ? IDEAS_TAB : i);
    // After the day is on the screen.
    setTimeout(() => showInPlan(itemId), 60);
  };
  const store = useStore.getState;
  const addDay = () => {
    undoable(trip.id, t("undo.dayAdded", { day: trip.days.length + 1 }), () => store().addDay(trip.id));
    select(trip.days.length);
  };
  const shiftDay = (by: number) => {
    undoable(trip.id, t("undo.dayMoved", { day: selected + 1, to: selected + 1 + by }), () =>
      store().moveDay(trip.id, selected, selected + by),
    );
    select(selected + by);
  };
  const copy = () => onCopy(copyTrip(trip, t("trip.copyName", { name: trip.name })));
  const exportCalendar = () => {
    const ics = tripCalendar(trip, timelines, { lang });
    if (ics) download(new Blob([ics], { type: "text/calendar;charset=utf-8" }), `${fileBase(trip.name)}.ics`);
  };
  const actions: PlanActions = {
    onEdit: (itemId) => setDialog({ kind: "editor", target: { kind: "edit", itemId } }),
    onMenu: (itemId) => setSheet({ kind: "card", itemId }),
    onAddStay: () => setDialog({ kind: "editor", target: { kind: "new", container, type: "stay" } }),
    onDayMenu: () => setSheet({ kind: "day" }),
    onDragStart: () => (touch.current = null),
  };

  // On the way one adds what was spent and how the day went as often as places; before it, only places.
  const underway = today !== undefined || ended;
  const addPlace = () => setDialog({ kind: "editor", target: { kind: "new", container } });
  /** The day on the screen, unless it is still to come. */
  const spentOn = selected >= 0 && (today === undefined || selected <= today) ? selected : today;
  const addExpense = () => setDialog({ kind: "expense", day: spentOn });
  const onAdd = () => {
    if (underway && selected >= 0) setSheet({ kind: "add" });
    else addPlace();
  };

  // The add button makes way while the plan scrolls down; scrolling up, the top and the end bring it back.
  const [addAway, setAddAway] = useState(false);
  const scrolledTo = useRef(0);
  const onScroll = ({ currentTarget: el }: React.UIEvent<HTMLElement>) => {
    const by = el.scrollTop - scrolledTo.current;
    const atEdge = el.scrollTop < 8 || el.scrollTop + el.clientHeight > el.scrollHeight - 24;
    // A finger resting on the screen moves it a little.
    if (!atEdge && Math.abs(by) < 8) return;
    scrolledTo.current = el.scrollTop;
    setAddAway(!atEdge && by > 0);
  };

  const touch = useRef<{ x: number; y: number } | null>(null);
  const last = trip.days.length - 1;
  const split = selected >= 0 && isSplitDay(timelines[selected]);
  const located = selected >= 0 ? trip.days[selected].itemIds.filter((id) => trip.items[id]?.location).length : 0;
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
            <div className="muted small">
              {[shortTripDates(trip, lang), budget && budgetLine(budget, lang)].filter(Boolean).join(" · ")}
            </div>
          </div>
          {today != null && selected !== today && !todayInView && (
            <button className="btn small today-btn" onClick={() => select(today)}>
              {t("phone.today")}
            </button>
          )}
          {/* In the bar, not at the end of the day strip, so they show whichever day is open. */}
          <div className="appbar-tabs">
            <button
              className="appbar-tab"
              aria-label={t("phone.budget")}
              aria-current={selected === BUDGET_TAB}
              onClick={() => select(BUDGET_TAB)}
            >
              <Icon name="wallet" />
              <span className="tab-label">{t("phone.budget")}</span>
            </button>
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
            <button
              className="appbar-tab"
              aria-label={sortOut ? `${t("trip.more")} – ${t("trip.sortOut")}: ${sortOut}` : t("trip.more")}
              aria-haspopup="menu"
              onClick={() => setSheet({ kind: "trip" })}
            >
              <Icon name="more" />
              <span className="tab-label">{t("trip.more")}</span>
              {sortOut > 0 && (
                <span className="appbar-count" aria-hidden>
                  {sortOut}
                </span>
              )}
            </button>
          </div>
        </header>

        <div className="day-strip" ref={strip}>
          {/* First and always in view: at the end of a long trip nobody finds them. */}
          <button
            aria-current={selected === IDEAS_TAB}
            aria-label={`${t("common.ideas")}: ${trip.ideas.length}`}
            className="day-chip ideas"
            onClick={() => select(IDEAS_TAB)}
          >
            <span className="chip-weekday">
              <Icon name="bulb" size={16} />
            </span>
            <span className="chip-date">{trip.ideas.length}</span>
            {/* A tablet has room for the word. */}
            <span className="chip-sum">{t("common.ideas")}</span>
          </button>
          {ended && (
            <button aria-current={selected === AFTER_TAB} className="day-chip after" onClick={() => select(AFTER_TAB)}>
              <Icon name="check" size={16} />
              {t("afterTrip.title")}
            </button>
          )}
          {trip.days.map((day, i) => {
            const date = tripDayDate(trip, i);
            const warn = warnList.filter((w) => w.dayIndex === i).length;
            return (
              <button
                key={day.id}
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
                {warn > 0 && (
                  <span className="chip-warn" role="img" aria-label={t("board.railWarnings", { n: warn })}>
                    {warn}
                  </span>
                )}
              </button>
            );
          })}
          <button className="day-chip add" aria-label={t("board.addDay")} onClick={addDay}>
            <Icon name="plus" size={20} />
          </button>
        </div>

        {hasMap && (
          <section className={`map-pane ${mapMode}`} aria-label={t("phone.mapOfDay")}>
            <div className="map-frame">
              <Suspense fallback={<div className="map" />}>
                <MapView tripId={trip.id} layers={layers} fitKey={`${selected}|${mapMode}|${landscape}|${pinsKey}`} highlightId={highlightId} onPinTap={onPinTap} />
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
          onScroll={onScroll}
          onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
          onTouchEnd={onTouchEnd}
        >
          {!online && (
            <p className="strip offline" role="status">
              <Icon name="cloud" size={14} /> {t(mapKept ? "offline.withMap" : "offline.note")}
            </p>
          )}
          {selected === REMINDERS_TAB ? (
            <RemindersView dated={!!trip.startDate} reminders={reminders} onDay={select} />
          ) : selected === ENTRY_TAB ? (
            <EntryView trip={trip} entry={trip.entry} onEdit={() => setDialog({ kind: "entry" })} onAsk={(question) => setDialog({ kind: "ask", question })} />
          ) : selected === BUDGET_TAB && budget ? (
            <BudgetView trip={trip} budget={budget} onDay={select} onEdit={() => setDialog({ kind: "budget" })} onExpense={addExpense} onEditExpense={(id) => setDialog({ kind: "expense", id })} />
          ) : selected === AFTER_TAB ? (
            <AfterTrip
              trip={trip}
              timelines={timelines}
              budget={budget}
              hasPhotos={(dayId) => attachments.has(journalPhotosOf(dayId))}
              onJournal={(day) => setDialog({ kind: "journal", day })}
              onSettle={() => setDialog({ kind: "budget", atSplit: true })}
              onSummary={() => setDialog({ kind: "summary" })}
              onCopy={copy}
            />
          ) : selected < 0 ? (
            <IdeasView {...actions} trip={trip} highlightId={highlightId} onSelect={setHighlightId} />
          ) : (
            <DayView
              {...actions}
              key={selected}
              forecasts={forecast}
              timelines={timelines}
              free={freeDays.get(trip.days[selected].id)}
              trip={trip}
              timeline={timelines[selected]}
              warnings={warnings}
              night={nights[selected]}
              rentals={rentals[selected]}
              isToday={selected === today}
              nextId={nextId}
              tomorrow={tomorrow}
              onTomorrow={() => select(selected + 1)}
              prompt={
                selected === today && (
                  <JournalPrompt
                    trip={trip}
                    dayId={trip.days[selected].id}
                    now={now}
                    hasPhotos={attachments.has(journalPhotosOf(trip.days[selected].id))}
                    onOpen={() => setDialog({ kind: "journal", day: selected })}
                  />
                )
              }
              highlightId={highlightId}
              onSelect={setHighlightId}
              spent={budget?.byDay[selected] ? formatMoney(budget.byDay[selected], budget.currency, lang) : undefined}
              cash={cashOn(budget, selected, lang)}
            />
          )}
        </main>
        {/* The budget has its own button for a new expense. */}
        {selected >= IDEAS_TAB && (
          <div className={`add-bar${addAway ? " away" : ""}`}>
            <button className="btn primary" aria-label={t("phone.addTitle")} onClick={onAdd}>
              <Icon name="plus" size={26} />
            </button>
          </div>
        )}
        {sheet?.kind === "trip" && (
          <ActionSheet
            title={trip.name}
            onClose={() => setSheet(undefined)}
            actions={[{ icon: "warn", label: t("trip.sortOut"), count: sortOut, onSelect: () => setDialog({ kind: "todo" }) }]}
            groups={[
              {
                actions: [
                  { icon: "search", label: t("phone.menuFind"), onSelect: () => setDialog({ kind: "find" }) },
                  { icon: "chat", label: t("ask.menu"), onSelect: () => setDialog({ kind: "ask" }) },
                ],
              },
              {
                title: t("phone.menuTrip"),
                actions: [
                  { icon: "call", label: t("emergency.title"), onSelect: () => setDialog({ kind: "emergency" }) },
                  trip.days.length > 0 && { icon: "book", label: t("journal.title").replace(/^\P{L}+/u, ""), onSelect: () => setDialog({ kind: "journal" }) },
                  !!trip.startDate && { icon: "bell", label: t("reminders.tab"), onSelect: () => select(REMINDERS_TAB) },
                  { icon: "bag", label: t("packing.menu"), onSelect: () => setDialog({ kind: "packing" }) },
                  trip.days.length > 0 && { icon: "list", label: t("summary.title"), onSelect: () => setDialog({ kind: "summary" }) },
                ],
              },
              {
                title: t("phone.menuPlan"),
                actions: [
                  { icon: "edit", label: t("trip.tripSettings"), onSelect: () => setDialog({ kind: "settings" }) },
                  { icon: "map", label: t("outline.title").replace(/^\P{L}+/u, ""), onSelect: () => setDialog({ kind: "outline" }) },
                  { icon: "cloud", label: t("trip.climate"), onSelect: () => setDialog({ kind: "climate" }) },
                  hasPlaces && { icon: "import", label: t("offlineMap.title"), onSelect: () => setDialog({ kind: "offlineMap" }) },
                ],
              },
            ]}
            last={{ icon: "export", label: t("phone.menuSend"), hint: t("phone.menuSendHint"), more: true, onSelect: () => setSheet({ kind: "send" }) }}
          />
        )}
        {sheet?.kind === "send" && (
          <ActionSheet
            title={t("phone.menuSend")}
            onClose={() => setSheet(undefined)}
            actions={[
              { icon: "people", label: t("exportMenu.share"), hint: t("exportMenu.shareHint"), onSelect: () => setDialog({ kind: "share" }) },
              { icon: "screen", label: t("phone.sendToPc"), hint: t("phone.sendToPcHint"), onSelect: onSend },
              hasDives && { icon: "open", label: t("phone.sendToDiveDeck"), hint: t("phone.sendToDiveDeckHint"), onSelect: onSendDives },
              !!trip.startDate && { icon: "calendar", label: t("exportMenu.ics"), hint: t("exportMenu.icsHint"), onSelect: exportCalendar },
              { icon: "copy", label: t("trip.copyTrip"), hint: t("trip.copyTripHint"), onSelect: copy },
            ]}
          />
        )}
        {sheet?.kind === "add" && (
          <ActionSheet
            title={t("phone.addTitle")}
            onClose={() => setSheet(undefined)}
            actions={[
              { icon: "map", label: t("phone.addPlace"), onSelect: addPlace },
              { icon: "wallet", label: t("phone.addExpense"), onSelect: addExpense },
              { icon: "book", label: t("phone.addJournal"), onSelect: () => setDialog({ kind: "journal", day: spentOn }) },
            ]}
          />
        )}
        {sheet?.kind === "day" && selected >= 0 && (
          <ActionSheet
            title={tripDayTitle(trip, selected, lang)}
            onClose={() => setSheet(undefined)}
            actions={[
              { icon: "search", label: t("board.whatsNearby"), onSelect: () => setDialog({ kind: "suggest", container }) },
              {
                icon: "navigate",
                label: t("board.bestOrder"),
                hint: split ? t("participants.noOptimize") : located < 2 ? t("board.needsTwo") : undefined,
                disabled: split || located < 2,
                onSelect: () => setDialog({ kind: "optimize", dayId: container }),
              },
              { icon: "book", label: t("journal.menuDay"), onSelect: () => setDialog({ kind: "journal", day: selected }) },
              { icon: "chat", label: t("ask.menuDay"), onSelect: () => setDialog({ kind: "ask", day: selected }) },
              selected > 0 && { icon: "back", label: t("board.moveEarlier"), onSelect: () => shiftDay(-1) },
              selected < last && { icon: "open", label: t("board.moveLater"), onSelect: () => shiftDay(1) },
              // A dated trip keeps at least one day; an early plan can go back to Ideas only.
              (trip.days.length > 1 || !trip.startDate) && {
                icon: "trash",
                label: t("board.removeDay"),
                hint: t("board.removeDayTitle"),
                danger: true,
                onSelect: () =>
                  undoable(trip.id, t("undo.dayRemoved", { day: selected + 1 }), () => store().removeDay(trip.id, container)),
              },
            ]}
          />
        )}
        {sheet?.kind === "card" && trip.items[sheet.itemId] && (
          <CardSheet
            trip={trip}
            itemId={sheet.itemId}
            vouchers={attach.count(sheet.itemId)}
            onVoucher={() => attach.open(sheet.itemId)}
            open={setSheet}
            openDialog={setDialog}
          />
        )}
        {(sheet?.kind === "move" || sheet?.kind === "copy") && trip.items[sheet.itemId] && (
          <MoveSheet trip={trip} itemId={sheet.itemId} copy={sheet.kind === "copy"} onClose={() => setSheet(undefined)} />
        )}
        {dialog && (
          <Suspense fallback={null}>
            <TripDialogs
              dialog={dialog}
              trip={trip}
              timelines={timelines}
              now={now}
              budget={budget}
              todos={todos}
              warnings={warnList}
              open={setDialog}
              onReveal={reveal}
              onDeleted={onDeleted}
              onAddFile={addFile}
            />
          </Suspense>
        )}
        <UndoToast tripId={trip.id} />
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

/** A card's menu: its place in the plan, what is around it, and deleting it. */
function CardSheet({
  trip,
  itemId,
  vouchers,
  onVoucher,
  open,
  openDialog,
}: {
  trip: Trip;
  itemId: string;
  /** How many vouchers the card has. */
  vouchers: number;
  onVoucher: () => void;
  open: (sheet?: Sheet) => void;
  openDialog: (dialog: Dialog) => void;
}) {
  const t = useT();
  const { moveItem, removeItem } = useStore.getState();
  const item = trip.items[itemId];
  const container = containerOfItem(trip, itemId) ?? IDEAS;
  const list = container === IDEAS ? trip.ideas : (trip.days.find((d) => d.id === container)?.itemIds ?? []);
  const at = list.indexOf(itemId);
  const moveTo = (index: number) =>
    undoable(trip.id, t("undo.moved", { title: item.title }), () => moveItem(trip.id, itemId, container, index));
  return (
    <ActionSheet
      title={`${itemIcon(item)} ${item.title}`}
      onClose={() => open()}
      actions={[
        { icon: "edit", label: t("common.edit"), onSelect: () => openDialog({ kind: "editor", target: { kind: "edit", itemId } }) },
        {
          icon: "ticket",
          label: `${t(vouchers ? "phoneDay.voucher" : "phoneDay.addVoucher")}${vouchers ? ` · ${vouchers}` : ""}`,
          onSelect: onVoucher,
        },
        { icon: "open", label: t("board.toDay"), onSelect: () => open({ kind: "move", itemId }) },
        { icon: "copy", label: t("board.copyToDay"), onSelect: () => open({ kind: "copy", itemId }) },
        at > 0 && { icon: "up", label: t("phone.moveUp"), onSelect: () => moveTo(at - 1) },
        at < list.length - 1 && { icon: "chevron", label: t("phone.moveDown"), onSelect: () => moveTo(at + 1) },
        !!item.location && {
          icon: "search",
          label: t("board.whatsNearby"),
          onSelect: () => openDialog({ kind: "suggest", container: IDEAS, anchorItemId: itemId }),
        },
        {
          icon: "trash",
          label: t("common.delete"),
          danger: true,
          // No "are you sure?": Undo in the note that follows brings the card back.
          onSelect: () => undoable(trip.id, t("undo.deleted", { title: item.title }), () => removeItem(trip.id, itemId)),
        },
      ]}
    />
  );
}

/** The days (and Ideas) a card, or a `copy` of it, can be moved to. */
function MoveSheet({ trip, itemId, copy, onClose }: { trip: Trip; itemId: string; copy?: boolean; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const { moveItem, copyItem } = useStore.getState();
  const from = copy ? undefined : containerOfItem(trip, itemId);
  const { title } = trip.items[itemId];
  const target = (id: ContainerId) => () => 
    undoable(trip.id, t(copy ? "undo.copied" : "undo.moved", { title }), () => (copy ? copyItem : moveItem)(trip.id, itemId, id));
  return (
    <ActionSheet
      title={`${t(copy ? "board.copyToDay" : "board.toDay")} ${title}`}
      onClose={onClose}
      actions={[
        from !== IDEAS && { icon: "bulb", label: t("common.ideas"), onSelect: target(IDEAS) },
        ...trip.days.map((d, i) => d.id !== from && { icon: "open" as const, label: tripDayTitle(trip, i, lang), onSelect: target(d.id) }),
      ]}
    />
  );
}

/** The cash-only payments on site on day `dayIndex`, one amount per currency: "MXN 600 · THB 300". */
function cashOn(budget: Budget | undefined, dayIndex: number, lang: Lang): string | undefined {
  const amounts = (budget?.cash ?? []).flatMap((need) =>
    need.byDay.filter((d) => d.dayIndex === dayIndex).map((d) => formatMoney(d.amount, need.currency, lang)),
  );
  return amounts.length ? amounts.join(" · ") : undefined;
}
