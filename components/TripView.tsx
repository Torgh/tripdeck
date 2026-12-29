"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useConfig } from "@/lib/config";
import { baggageChecks } from "@/lib/baggage";
import { formatDecimal } from "@/lib/time";
import { computeClockNotes, mergeIssues } from "@/lib/clock";
import { dayWarnings } from "@/lib/dayRail";
import { computeDiveWarnings } from "@/lib/diveSafety";
import { emergencyMissing } from "@/lib/emergency";
import { entryActions, entryState } from "@/lib/entry";
import { useElevations, useHydrated, useRouteLegs, useTimeZones, useTripBudget } from "@/lib/hooks";
import { formatMoney, isOverLimit, limitUsed } from "@/lib/money";
import { scrollToCard } from "@/lib/scrollToCard";
import { useStore, useTrip } from "@/lib/store";
import { copyTrip } from "@/lib/tripOps";
import { defaultDayIndex, hasEnded, tripDates } from "@/lib/itinerary";
import { withoutIssues, computeTripTimeline } from "@/lib/timeline";
import { download, fileBase } from "@/lib/download";
import { tripCalendar } from "@/lib/ics";
import { outlineLine } from "@/lib/outline";
import { packingProgress } from "@/lib/packing";
import { tripTodos } from "@/lib/todo";
import { readTripUrl, tripQuery } from "@/lib/tripUrl";
import { IDEAS, type ContainerId, type Item } from "@/lib/types";
import { useDiveDeck } from "@/lib/useDiveDeck";
import { useForecast } from "@/lib/useForecast";
import { useLang, useT } from "@/lib/useLang";
import { usePerson } from "@/lib/usePerson";
import { Board, type RailTool, type ShowHow } from "./Board";
import { ExportMenu } from "./ExportMenu";
import { Icon } from "./Icon";
import type { EditorTarget } from "./ItemEditor";
import { Menu } from "./Menu";
import { MapShowButton, Splitter, useMapWidth } from "./Splitter";
import { SyncBadge } from "./SyncAgent";
import { TripMap } from "./TripMap";
import { UndoToast } from "./UndoToast";
import { useVouchers } from "@/lib/useVouchers";
import { journalPhotosOf } from "@/lib/journal";
import { AfterTrip } from "./AfterTrip";

// Dialogs are downloaded after the board, not with it.
const dialogs = {
  editor: () => import("./ItemEditor").then((m) => m.ItemEditor),
  item: () => import("./ItemDetails").then((m) => m.ItemDetails),
  suggest: () => import("./SuggestDialog").then((m) => m.SuggestDialog),
  optimize: () => import("./OptimizeDialog").then((m) => m.OptimizeDialog),
  import: () => import("./ImportDialog").then((m) => m.ImportDialog),
  settings: () => import("./TripSettings").then((m) => m.TripSettings),
  todo: () => import("./TodoDialog").then((m) => m.TodoDialog),
  budget: () => import("./BudgetDialog").then((m) => m.BudgetDialog),
  entry: () => import("./EntryDialog").then((m) => m.EntryDialog),
  emergency: () => import("./EmergencyDialog").then((m) => m.EmergencyDialog),
  climate: () => import("./ClimateDialog").then((m) => m.ClimateDialog),
  summary: () => import("./SummaryDialog").then((m) => m.SummaryDialog),
  packing: () => import("./PackingDialog").then((m) => m.PackingDialog),
  journal: () => import("./WebJournal").then((m) => m.WebJournal),
  outline: () => import("./OutlineDialog").then((m) => m.OutlineDialog),
  share: () => import("./ShareDialog").then((m) => m.ShareDialog),
  find: () => import("./FindDialog").then((m) => m.FindDialog),
};
const ItemEditor = dynamic(dialogs.editor, { ssr: false });
const ItemDetails = dynamic(dialogs.item, { ssr: false });
const SuggestDialog = dynamic(dialogs.suggest, { ssr: false });
const OptimizeDialog = dynamic(dialogs.optimize, { ssr: false });
const ImportDialog = dynamic(dialogs.import, { ssr: false });
const TripSettings = dynamic(dialogs.settings, { ssr: false });
const TodoDialog = dynamic(dialogs.todo, { ssr: false });
const BudgetDialog = dynamic(dialogs.budget, { ssr: false });
const EntryDialog = dynamic(dialogs.entry, { ssr: false });
const EmergencyDialog = dynamic(dialogs.emergency, { ssr: false });
const ClimateDialog = dynamic(dialogs.climate, { ssr: false });
const SummaryDialog = dynamic(dialogs.summary, { ssr: false });
const PackingDialog = dynamic(dialogs.packing, { ssr: false });
const WebJournal = dynamic(dialogs.journal, { ssr: false });
const OutlineDialog = dynamic(dialogs.outline, { ssr: false });
const ShareDialog = dynamic(dialogs.share, { ssr: false });
const FindDialog = dynamic(dialogs.find, { ssr: false });

/**
 * With the offline service worker running, fetch the dialogs once the board is idle: it keeps what
 * was fetched, so they open offline too, even if none was opened while online.
 */
function usePrefetchDialogs() {
  useEffect(() => {
    if (!navigator.serviceWorker?.controller) return;
    const load = () => Object.values(dialogs).forEach((fetchDialog) => fetchDialog().catch(() => undefined));
    if (!("requestIdleCallback" in window)) {
      const timer = setTimeout(load, 2000);
      return () => clearTimeout(timer);
    }
    const id = requestIdleCallback(load, { timeout: 5000 });
    return () => cancelIdleCallback(id);
  }, []);
}

type Dialog =
  /** `back`: opened from the card's details, which show again after it. */
  | { kind: "editor"; target: EditorTarget; back?: boolean }
  | { kind: "item"; itemId: string }
  | { kind: "suggest"; container: ContainerId; anchorItemId?: string }
  | { kind: "optimize"; dayId: string }
  | { kind: "import" }
  | { kind: "settings" }
  | { kind: "todo" }
  | { kind: "budget"; atSplit?: boolean }
  | { kind: "entry" | "emergency" }
  | { kind: "climate" }
  | { kind: "journal"; day?: number }
  | { kind: "summary" | "packing" }
  | { kind: "outline" }
  | { kind: "share" | "find" };

export function TripView({ tripId }: { tripId: string | null }) {
  const hydrated = useHydrated();
  const trip = useTrip(tripId);
  // A reload or a shared link opens what was on the screen.
  const params = useSearchParams();
  const [linked] = useState(() => readTripUrl(params));
  const [picked, setPicked] = useState<ContainerId[]>(linked.days);
  const [mapAll, setMapAll] = useState(false);
  const router = useRouter();
  const [highlightId, setHighlightId] = useState<string>();
  const [dialog, setDialog] = useState<Dialog | null>(linked.dialog ?? null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      // An open dialog may hold something typed. A link can name one that has nothing to show.
      setDialog((open) => (open && document.querySelector('[role="dialog"]') ? open : { kind: "find" }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const [tab, setTab] = useState<"board" | "map">(linked.tab);
  useEffect(() => {
    if (!tripId) return;
    const query = tripQuery(tripId, { days: picked, tab, dialog });
    // In place of the entry, not a new one: Back still leaves the trip.
    if (query !== window.location.search) window.history.replaceState(null, "", query);
  }, [tripId, picked, tab, dialog]);
  const mapWidth = useMapWidth();
  const person = usePerson(trip);
  const ai = useConfig()?.ai ?? false;
  const lang = useLang();
  const t = useT();

  // After the trip there is nothing left to sort out.
  const ended = !!trip && hasEnded(trip, new Date());
  const timelines = useMemo(() => {
    const computed = trip ? computeTripTimeline(trip, lang) : [];
    return ended ? withoutIssues(computed) : computed;
  }, [trip, lang, ended]);
  useRouteLegs(trip, timelines);
  usePrefetchDialogs();
  useElevations(trip);
  useTimeZones(trip);
  useDiveDeck(trip);

  const warnings = useMemo(
    () => (trip && !ended ? mergeIssues(computeDiveWarnings(trip, timelines, lang), computeClockNotes(trip, timelines, lang)) : new Map()),
    [trip, ended, timelines, lang],
  );
  // One "now" for the page: the forecast only changes by the day.
  const [now] = useState(() => new Date());
  const forecast = useForecast(trip, now);
  const vouchers = useVouchers(trip?.id);
  const todos = useMemo(() => (trip && !ended ? tripTodos(trip) : []), [trip, ended]);
  const warnList = useMemo(() => (trip && !ended ? dayWarnings(trip, timelines, warnings) : []), [trip, ended, timelines, warnings]);
  const warnCounts = useMemo(
    () => trip?.days.map((_, i) => warnList.filter((w) => w.dayIndex === i).length) ?? [],
    [trip, warnList],
  );
  // The days open on the board: the ones picked that still exist, else today (or the first day).
  const shown = useMemo(() => {
    if (!trip) return [];
    const open = picked.filter((id) => id === IDEAS || trip.days.some((d) => d.id === id));
    if (open.length) return open;
    return trip.days.length ? [trip.days[defaultDayIndex(trip, new Date())].id] : [IDEAS];
  }, [trip, picked]);
  const budget = useTripBudget(trip);
  const entry = useMemo(() => (trip ? entryState(trip, lang) : undefined), [trip, lang]);

  // Stable, so the board's cards (memoised) don't re-render because of new handlers.
  const onEdit = useCallback(
    (itemId: string, t?: "details" | "tips") => setDialog({ kind: "editor", target: { kind: "edit", itemId, tab: t } }),
    [],
  );
  const onOpen = useCallback((itemId: string) => setDialog({ kind: "item", itemId }), []);
  const onAdd = useCallback(
    (container: ContainerId, type?: Item["type"]) => setDialog({ kind: "editor", target: { kind: "new", container, type } }),
    [],
  );
  const onSuggest = useCallback(
    (container: ContainerId, anchorItemId?: string) => setDialog({ kind: "suggest", container, anchorItemId }),
    [],
  );
  const onJournal = useCallback((day: number) => setDialog({ kind: "journal", day }), []);
  const onOutline = useCallback(() => setDialog({ kind: "outline" }), []);
  const onOptimize = useCallback((dayId: string) => setDialog({ kind: "optimize", dayId }), []);

  if (!hydrated) return <main className="home muted">{t("common.loading")}</main>;
  if (!trip) {
    return (
      <main className="home">
        <p>{t("trip.notFound")}</p>
        <Link href="/">{t("trip.allTrips")}</Link>
      </main>
    );
  }

  const exportTrip = () =>
    download(
      new Blob([JSON.stringify(trip, null, 2)], { type: "application/json" }),
      `${trip.name.replace(/[^\w-]+/g, "-").toLowerCase() || "trip"}.tripdeck.json`,
    );
  const exportCalendar = () => {
    const ics = tripCalendar(trip, timelines, { lang });
    if (ics) download(new Blob([ics], { type: "text/calendar;charset=utf-8" }), `${fileBase(trip.name)}.ics`);
  };

  /** Ideas first, then the days in trip order. */
  const inOrder = (ids: ContainerId[]) =>
    [...ids].sort((a, b) => trip.days.findIndex((d) => d.id === a) - trip.days.findIndex((d) => d.id === b));
  /** The day opened last: where a Shift-click range starts. */
  const anchor = picked[picked.length - 1] ?? shown[0];
  const onShow = (id: ContainerId, how: ShowHow) => {
    if (how === "only") return setPicked([id]);
    if (how === "range" && id !== IDEAS) {
      const a = trip.days.findIndex((d) => d.id === anchor);
      const b = trip.days.findIndex((d) => d.id === id);
      if (a < 0 || b < 0) return setPicked([id]);
      const range = trip.days.slice(Math.min(a, b), Math.max(a, b) + 1).map((d) => d.id);
      // The anchor stays last, so the next Shift-click starts from it again.
      return setPicked([...range.filter((x) => x !== anchor), anchor]);
    }
    if (shown.includes(id)) return setPicked(shown.length > 1 ? shown.filter((x) => x !== id) : shown);
    setPicked([...shown, id]);
  };
  const onHide = (id: ContainerId) => setPicked(shown.filter((x) => x !== id));
  const onReveal = (itemId: string) => {
    setHighlightId(itemId);
    setTab("board");
    const where = trip.ideas.includes(itemId) ? IDEAS : trip.days.find((d) => d.itemIds.includes(itemId))?.id;
    if (where && !shown.includes(where)) setPicked([where]);
    // After the day is on the board.
    setTimeout(() => scrollToCard(`item-${itemId}`, "center"), 60);
  };
  const sortOut = todos.length + warnList.length;

  const hasPlaces =
    Object.values(trip.items).some((i) => i.location && i.type !== "transport") || !!trip.outline?.some((s) => s.location);
  const close = () => setDialog(null);

  // The trip's own views, a click away under the days instead of in the "…" menu.
  const openEntry = entryActions(trip).length;
  const packed = packingProgress(trip);
  const tooHeavy = ended ? 0 : Math.max(0, ...baggageChecks(trip).map((c) => c.overG));
  const missing = emergencyMissing(trip);
  const copy = () => {
    const copied = copyTrip(trip, t("trip.copyName", { name: trip.name }));
    useStore.getState().saveTrip(copied);
    router.push(`/trip?id=${copied.id}`);
  };
  const tools: RailTool[] = [
    // Back to it from a day.
    ...(ended ? [{ key: "after", icon: "check" as const, label: t("afterTrip.title"), onOpen: () => setPicked([]) }] : []),
    {
      key: "entry",
      icon: "passport",
      label: t("trip.entry"),
      detail: ended
        ? undefined
        : entry?.kind === "none"
          ? t("trip.entryNone")
          : entry?.kind === "stale"
            ? t("trip.entryOutdated")
            : openEntry
              ? t("trip.entryOpen", { n: openEntry })
              : t("trip.entryDone"),
      attention: !ended && (entry?.kind === "stale" || openEntry > 0),
      onOpen: () => setDialog({ kind: "entry" }),
    },
    {
      key: "emergency",
      icon: "call",
      label: t("emergency.title"),
      detail: ended ? undefined : missing ? t("emergency.toFill", { n: missing }) : t("emergency.complete"),
      onOpen: () => setDialog({ kind: "emergency" }),
    },
    ...(budget
      ? [
          {
            key: "budget",
            icon: "wallet" as const,
            label: t("trip.budget"),
            detail:
              limitUsed(budget) || budget.limit
                ? budget.limit
                  ? t("trip.budgetOf", { total: formatMoney(limitUsed(budget), budget.currency, lang), limit: formatMoney(budget.limit, budget.currency, lang) })
                  : formatMoney(limitUsed(budget), budget.currency, lang)
                : undefined,
            attention: isOverLimit(budget),
            onOpen: () => setDialog({ kind: "budget" }),
          },
        ]
      : []),
    {
      key: "packing",
      icon: "bag",
      label: t("packing.menu"),
      detail: tooHeavy ? t("packing.over", { n: formatDecimal(tooHeavy / 1000, lang) }) : packed.total ? t("packing.progress", packed) : undefined,
      attention: !ended && tooHeavy > 0,
      onOpen: () => setDialog({ kind: "packing" }),
    },
    ...(hasPlaces || trip.destination.trim()
      ? [{ key: "climate", icon: "cloud" as const, label: t("trip.climate"), onOpen: () => setDialog({ kind: "climate" }) }]
      : []),
    ...(trip.days.length > 0
      ? [{ key: "summary", icon: "list" as const, label: t("trip.summary"), onOpen: () => setDialog({ kind: "summary" }) },
          { key: "journal", icon: "book" as const, label: t("journal.title"), onOpen: () => setDialog({ kind: "journal" }) }]
      : []),
  ];

  return (
    <div className="trip">
      <a
        className="skip-link"
        href="#trip-plan"
        onClick={(e) => {
          // Not by the address: that holds what is on the screen.
          e.preventDefault();
          document.getElementById("trip-plan")?.focus();
        }}
      >
        {t("trip.skipToPlan")}
      </a>
      <header className="topbar">
        <Link href="/" className="icon-btn" aria-label={t("common.allTrips")} title={t("common.allTrips")}>
          <Icon name="back" size={20} />
        </Link>
        <div className="trip-title">
          <h1>{trip.name}</h1>
          <div className="small muted">
            {trip.destination} ·{" "}
            {trip.startDate ? (
              tripDates(trip, lang)
            ) : (
              <button className="linklike" title={t("tripSettings.title")} onClick={() => setDialog({ kind: "settings" })}>
                {tripDates(trip, lang)}
              </button>
            )}
            {(trip.outline?.length || !trip.startDate) && (
              <>
                {" · "}
                <button className="linklike" title={t("trip.outlineTitle")} onClick={() => setDialog({ kind: "outline" })}>
                  {trip.outline?.length ? t("trip.outline", { line: outlineLine(trip.outline) }) : t("trip.outlineSketch")}
                </button>
              </>
            )}
            {budget && (limitUsed(budget) > 0 || !!budget.limit) && (
              <>
                {" · "}
                <button
                  className="linklike quiet"
                  style={isOverLimit(budget) ? { color: "var(--warn)" } : undefined}
                  title={t("trip.budget")}
                  onClick={() => setDialog({ kind: "budget" })}
                >
                  {budget.limit
                    ? t("trip.budgetOf", {
                        total: formatMoney(limitUsed(budget), budget.currency, lang),
                        limit: formatMoney(budget.limit, budget.currency, lang),
                      })
                    : formatMoney(limitUsed(budget), budget.currency, lang)}
                </button>
              </>
            )}
          </div>
        </div>
        <div className="mobile-tabs">
          <button className={`btn small${tab === "board" ? " primary" : ""}`} onClick={() => setTab("board")}>
            {t("trip.plan")}
          </button>
          <button className={`btn small${tab === "map" ? " primary" : ""}`} onClick={() => setTab("map")}>
            {t("trip.map")}
          </button>
        </div>
        <div className="actions">
          <SyncBadge />
          <button className="btn icon-only" onClick={() => setDialog({ kind: "find" })} aria-label={t("trip.find")} title={`${t("trip.find")} (Ctrl+K)`}>
            <Icon name="search" />
          </button>
          {/* Always there before the trip ends: own to-dos are added in it. */}
          {!ended && (
            <button className={`btn${sortOut ? " sort-out" : ""}`} onClick={() => setDialog({ kind: "todo" })} title={t("trip.sortOut")}>
              <Icon name={sortOut ? "warn" : "check"} />
              <span className="label">{t("trip.sortOut")}</span>
              {sortOut > 0 && <span className="count">{sortOut}</span>}
            </button>
          )}
          <button className="btn" onClick={() => setDialog({ kind: "import" })} title={t("trip.importBooking")}>
            <Icon name="import" />
            <span className="label">{t("trip.importBooking")}</span>
          </button>
          <ExportMenu
            tripId={trip.id}
            dated={!!trip.startDate}
            onJson={exportTrip}
            onCalendar={exportCalendar}
            onShare={() => setDialog({ kind: "share" })}
          />
          <Menu
            label={t("trip.more")}
            button={<Icon name="more" />}
            entries={[
              { label: t("trip.tripSettings"), onSelect: () => setDialog({ kind: "settings" }) },
              {
                label: t("trip.copyTrip"),
                hint: t("trip.copyTripHint"),
                onSelect: copy,
              },
              { label: t("trip.settingsShort"), hint: t("trip.appSettings"), onSelect: () => router.push("/settings") },
            ]}
          />
        </div>
      </header>

      <main id="trip-plan" tabIndex={-1} className={`workspace${mapWidth.hidden ? " map-hidden" : ""}`} data-tab={tab} style={mapWidth.style}>
        <Board
          trip={trip}
          timelines={timelines}
          warnings={warnings}
          ai={ai}
          highlightId={highlightId}
          shown={inOrder(shown)}
          warnCounts={warnCounts}
          forecast={forecast}
          vouchers={vouchers}
          tools={tools}
          lead={
            ended &&
            !picked.length && (
              <AfterTrip
                trip={trip}
                timelines={timelines}
                budget={budget}
                hasPhotos={(dayId) => !!vouchers.get(journalPhotosOf(dayId))?.length}
                onJournal={onJournal}
                onSettle={() => setDialog({ kind: "budget", atSplit: true })}
                onSummary={() => setDialog({ kind: "summary" })}
                onCopy={copy}
              />
            )
          }
          onShow={onShow}
          onHide={onHide}
          onReveal={onReveal}
          onHighlight={setHighlightId}
          onEdit={onEdit}
          onOpen={onOpen}
          onAdd={onAdd}
          onSuggest={onSuggest}
          onOptimize={onOptimize}
          onOutline={onOutline}
          onJournal={onJournal}
        />
        {mapWidth.hidden && <MapShowButton onShow={() => mapWidth.hide(false)} />}
        {!mapWidth.hidden && <Splitter pct={mapWidth.pct} setPct={mapWidth.setPct} save={mapWidth.save} hide={mapWidth.hide} />}
        <div className="map-pane">
          <div className="map-filter">
            <select
              value={mapAll ? "all" : "shown"}
              onChange={(e) => setMapAll(e.target.value === "all")}
              aria-label={t("trip.daysOnMap")}
            >
              <option value="shown">{t("trip.shownDays")}</option>
              <option value="all">{t("trip.allDays")}</option>
            </select>
          </div>
          <TripMap trip={trip} days={mapAll ? null : shown} person={person} highlightId={highlightId} onMarkerClick={onReveal} />
        </div>
      </main>

      {dialog?.kind === "item" && trip.items[dialog.itemId] && (
        <ItemDetails
          trip={trip}
          itemId={dialog.itemId}
          timelines={timelines}
          warnings={warnings}
          vouchers={vouchers}
          onEdit={() => setDialog({ kind: "editor", target: { kind: "edit", itemId: dialog.itemId }, back: true })}
          onClose={close}
        />
      )}
      {dialog?.kind === "editor" && (
        <ItemEditor
          trip={trip}
          target={dialog.target}
          ai={ai}
          onClose={dialog.back && dialog.target.kind === "edit" ? () => onOpen((dialog.target as { itemId: string }).itemId) : close}
        />
      )}
      {dialog?.kind === "suggest" && (
        <SuggestDialog trip={trip} container={dialog.container} anchorItemId={dialog.anchorItemId} ai={ai} onClose={close} />
      )}
      {dialog?.kind === "optimize" && <OptimizeDialog trip={trip} dayId={dialog.dayId} ai={ai} onClose={close} />}
      {dialog?.kind === "import" && <ImportDialog trip={trip} ai={ai} onClose={close} />}
      {dialog?.kind === "settings" && <TripSettings trip={trip} undoableDelete onDeleted={() => router.push("/")} onClose={close} />}
      {dialog?.kind === "budget" && budget && (
        <BudgetDialog
          trip={trip}
          budget={budget}
          atSplit={dialog.atSplit}
          onEdit={(itemId) => setDialog({ kind: "editor", target: { kind: "edit", itemId } })}
          onClose={close}
        />
      )}
      {dialog?.kind === "entry" && <EntryDialog trip={trip} onClose={close} />}
      {dialog?.kind === "emergency" && <EmergencyDialog trip={trip} onClose={close} />}
      {dialog?.kind === "outline" && <OutlineDialog trip={trip} onClose={close} />}
      {dialog?.kind === "share" && <ShareDialog trip={trip} timelines={timelines} onClose={close} />}
      {dialog?.kind === "packing" && <PackingDialog trip={trip} onEdit={(itemId) => setDialog({ kind: "editor", target: { kind: "edit", itemId } })} onClose={close} />}
      {dialog?.kind === "journal" && <WebJournal trip={trip} day={dialog.day} onClose={close} />}
      {dialog?.kind === "climate" && <ClimateDialog trip={trip} onClose={close} />}
      {dialog?.kind === "summary" && <SummaryDialog trip={trip} timelines={timelines} budget={budget} onClose={close} />}
      {dialog?.kind === "find" && (
        <FindDialog
          trip={trip}
          onReveal={(itemId) => {
            close();
            onReveal(itemId);
          }}
          onClose={close}
        />
      )}
      {dialog?.kind === "todo" && (
        <TodoDialog
          trip={trip}
          todos={todos}
          warnings={warnList}
          onReveal={(itemId) => {
            close();
            onReveal(itemId);
          }}
          onEdit={(itemId) => setDialog({ kind: "editor", target: { kind: "edit", itemId } })}
          onAddStay={(dayId) => setDialog({ kind: "editor", target: { kind: "new", container: dayId, type: "stay" } })}
          onEntry={() => setDialog({ kind: "entry" })}
          onStep={(kind) => setDialog({ kind })}
          onClose={close}
        />
      )}
      <UndoToast tripId={trip.id} />
    </div>
  );
}
