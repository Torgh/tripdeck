"use client";

import { StatusChip } from "./StatusChip";
import {
  closestCenter,
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { memo, useCallback, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { DivePrepBadge } from "@/components/DivePrep";
import { prepChanges } from "@/lib/divePrep";
import { daySummary } from "@/lib/dayRail";
import { routeKey } from "@/lib/geo";
import { titleSaysRoute } from "@/lib/types";
import { useDragSpeech } from "@/lib/useDragSpeech";
import { themed } from "@/lib/colors";
import { LOCALE, type Lang } from "@/lib/i18n";
import { ideasForFreeDays, type FreeDay } from "@/lib/ideaFit";
import { hasEnded, navigationUrl, placeUrl, todayIndex, tripDayTitle } from "@/lib/itinerary";
import type { DayForecast } from "@/lib/forecast";
import type { VoucherInfo } from "@/lib/vouchers";
import { dayColor } from "@/lib/mapLayers";
import { formatMoney, priceText, type Budget } from "@/lib/money";
import { defaultModeTo, rentalsOf, type RentalDay } from "@/lib/rentals";
import { nightsOf, stayColorIndex, type Night } from "@/lib/stays";
import { containersOf, useStore } from "@/lib/store";
import { undoable } from "@/lib/undo";
import { LeaveBy } from "./LeaveBy";
import { formatDayLabel, formatDecimal, formatDuration, formatHm } from "@/lib/time";
import { endText, freshRoute, getLeg, leavesForGood, legDistance, type DayTimeline, type Issue, type IssueFix, type TimelineEntry, fixedDayStart } from "@/lib/timeline";
import { transitStepLine, vehicleIcon } from "@/lib/transit";
import {
  diveGas,
  IDEAS,
  isRoutable,
  itemIcon,
  headsFor,
  leavesFrom,
  meetingText,
  legKey,
  MANUAL_MODES,
  ROUTABLE_MODES,
  type ContainerId,
  type Item,
  type Leg,
  type RouteResult,
  type TravelMode,
  type Trip,
} from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { DayWeather, WeatherAlert } from "./DayWeather";
import { Icon, type IconName } from "./Icon";
import { Menu } from "./Menu";
import { bookingHolder } from "@/lib/sharedBooking";
import { voucherUrl } from "@/lib/useVouchers";
import { dayFor, isSplitDay, participantsOf, waysOf, whoText, type Way } from "@/lib/participants";
import { usePerson } from "@/lib/usePerson";
import { Avatars, PersonSwitch, SplitPlan } from "./People";
import { journalPhotosOf } from "@/lib/journal";
import { JournalPrompt } from "./JournalPrompt";

/** Hues kept apart from DAY_COLORS so a stay never looks like a day; no amber, which means a warning. */
export const STAY_COLORS = ["#0d9488", "#db2777", "#4f46e5", "#65a30d", "#0891b2", "#9333ea", "#dc2626"];
/** Rentals get their own, quieter hues so they do not read as a hotel or a warning. */
export const RENTAL_COLORS = ["#475569", "#8a6a4f", "#0f766e", "#9f1239"];

/** Drop target of a day (or Ideas) shown on the board. */
const COL = "col:";
/** A day (or Ideas) in the list of days: a drop target for cards, and dragged to move the day. */
const RAIL = "rail:";

export interface BoardHandlers {
  onHighlight: (itemId: string) => void;
  /** Show the card's day on the board if it is not, then highlight the card and scroll to it. */
  onReveal: (itemId: string) => void;
  onEdit: (itemId: string, tab?: "details" | "tips") => void;
  /** Shows everything on the card, to read. */
  onOpen: (itemId: string) => void;
  onAdd: (container: ContainerId, type?: Item["type"]) => void;
  onSuggest: (container: ContainerId, anchorItemId?: string) => void;
  onOptimize: (dayId: string) => void;
  /** Sketch the route: regions and the days in each. */
  onOutline: () => void;
  /**
   * Open a day (or Ideas) on the board: `only` it, `toggle` it beside the open ones (Ctrl-click), or the
   * `range` of days from the last one opened to it (Shift-click).
   */
  onShow: (container: ContainerId, how: ShowHow) => void;
  onHide: (container: ContainerId) => void;
  /** The journal, open on a day. */
  onJournal: (day: number) => void;
}

export type ShowHow = "only" | "toggle" | "range";

/** How a click on a day in the list opens it. */
const showHow = (e: React.MouseEvent): ShowHow => (e.shiftKey ? "range" : e.ctrlKey || e.metaKey ? "toggle" : "only");

interface BoardProps extends BoardHandlers {
  trip: Trip;
  /** In-app AI configured (API key). Without it Suggest/Optimize use maps data and the algorithm only. */
  ai: boolean;
  timelines: DayTimeline[];
  warnings: Map<string, Issue[]>;
  highlightId?: string;
  /** The days (or Ideas) open on the board. */
  shown: ContainerId[];
  /** Warnings on each day's cards, by day index. */
  warnCounts: number[];
  /** The weather of the coming days, by day id. */
  forecast: Map<string, DayForecast>;
  /** Vouchers and tickets, by card id. */
  vouchers: Map<string, VoucherInfo[]>;
  /** The trip's own views, kept in the list under the days: entry rules, climate, budget, summary. */
  tools?: RailTool[];
  /** What each day costs is beside its times. */
  budget?: Budget;
  /** Shown above the days: what is left to do after the trip. */
  lead?: React.ReactNode;
}

/** A view of the whole trip, one click away in the list of days. */
export interface RailTool {
  key: string;
  icon: IconName;
  label: string;
  /** A short line under it: the budget so far, what is still open. */
  detail?: string;
  /** Something needs doing there: drawn in the warning colour. */
  attention?: boolean;
  onOpen: () => void;
}

type Containers = Record<ContainerId, string[]>;

function findIn(containers: Containers, id: string): ContainerId | undefined {
  if (id.startsWith(COL)) return id.slice(COL.length);
  return Object.keys(containers).find((k) => containers[k].includes(id));
}

/**
 * The trip's plan: the list of days on the left, and the days open next to it. Cards are
 * dragged within and between the open days, or onto a day in the list; days are dragged in the list.
 */
export function Board(props: BoardProps) {
  const { trip } = props;
  const t = useT();
  const lang = useLang();
  const setContainers = useStore((s) => s.setContainers);
  const moveDay = useStore((s) => s.moveDay);
  const [drag, setDrag] = useState<Containers | null>(null);
  const dragRef = useRef<Containers | null>(null);
  const [active, setActive] = useState<{ type: "item" | "column"; id: string } | null>(null);
  const containers = drag ?? containersOf(trip);
  const nights = useMemo(() => nightsOf(trip), [trip]);
  const staySlots = useMemo(() => stayColorIndex(nights), [nights]);
  const rentals = useMemo(() => rentalsOf(trip, lang), [trip, lang]);
  const freeDays = useMemo(
    () => new Map((hasEnded(trip, new Date()) ? [] : ideasForFreeDays(trip, props.timelines)).map((f) => [f.dayId, f])),
    [trip, props.timelines],
  );
  const today = todayIndex(trip, new Date());
  const rentalColors = useMemo(() => {
    const ids = [...new Set(rentals.flat().map((r) => r.rental.id))];
    return new Map(ids.map((id, i) => [id, themed(RENTAL_COLORS[i % RENTAL_COLORS.length])]));
  }, [rentals]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const speech = useDragSpeech((id) => {
    const day = trip.days.findIndex((d) => id === d.id || id === RAIL + d.id || id === COL + d.id);
    return trip.items[id]?.title ?? (day >= 0 ? tripDayTitle(trip, day, lang) : t("common.ideas"));
  });

  const updateDrag = (next: Containers | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  const collision: CollisionDetection = (args) => {
    if (active?.type === "column") {
      return closestCenter({
        ...args,
        droppableContainers: args.droppableContainers.filter(
          (c) => String(c.id).startsWith(RAIL) && c.id !== RAIL + IDEAS,
        ),
      });
    }
    const within = pointerWithin(args);
    const rail = within.find((c) => String(c.id).startsWith(RAIL));
    if (rail) return [rail];
    const overItems = within.filter((c) => !String(c.id).startsWith(COL));
    if (overItems.length) return overItems;
    const column = within.find((c) => String(c.id).startsWith(COL));
    if (column) {
      // In a column gap: snap to the nearest card of that column, or the column itself if empty.
      const ids = new Set((dragRef.current ?? containers)[String(column.id).slice(COL.length)] ?? []);
      const cards = args.droppableContainers.filter((c) => ids.has(String(c.id)));
      return cards.length ? closestCenter({ ...args, droppableContainers: cards }) : [column];
    }
    return closestCorners({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) => !String(c.id).startsWith(RAIL)),
    });
  };

  const onDragStart = ({ active: a }: DragStartEvent) => {
    const type = a.data.current?.type === "column" ? "column" : "item";
    setActive({ type, id: String(a.id) });
    if (type === "item") updateDrag(containersOf(trip));
  };

  const onDragOver = ({ active: a, over }: DragOverEvent) => {
    const current = dragRef.current;
    if (!over || !current || a.data.current?.type === "column") return;
    const activeId = String(a.id);
    const overId = String(over.id);
    // Over a day in the list: the card goes there when dropped, at the end of the day.
    if (overId.startsWith(RAIL)) return;
    const from = findIn(current, activeId);
    const to = findIn(current, overId);
    if (!from || !to || from === to) return;
    const toList = current[to].filter((id) => id !== activeId);
    let index = overId.startsWith(COL) ? toList.length : toList.indexOf(overId);
    const translated = a.rect.current.translated;
    if (!overId.startsWith(COL) && translated && translated.top > over.rect.top + over.rect.height / 2) index += 1;
    if (index < 0) index = toList.length;
    toList.splice(index, 0, activeId);
    updateDrag({ ...current, [from]: current[from].filter((id) => id !== activeId), [to]: toList });
  };

  const onDragEnd = ({ active: a, over }: DragEndEvent) => {
    if (a.data.current?.type === "column") {
      const from = trip.days.findIndex((d) => RAIL + d.id === a.id);
      const to = trip.days.findIndex((d) => RAIL + d.id === over?.id);
      if (from >= 0 && to >= 0 && from !== to)
        undoable(trip.id, t("undo.dayMoved", { day: from + 1, to: to + 1 }), () => moveDay(trip.id, from, to));
    } else if (dragRef.current) {
      let next = dragRef.current;
      const activeId = String(a.id);
      const overId = over ? String(over.id) : "";
      if (overId.startsWith(RAIL)) {
        const target = overId.slice(RAIL.length);
        next = Object.fromEntries(Object.entries(next).map(([k, ids]) => [k, ids.filter((id) => id !== activeId)]));
        next[target] = [...(next[target] ?? []), activeId];
      } else {
        const container = findIn(next, activeId);
        if (over && container && findIn(next, overId) === container && !overId.startsWith(COL)) {
          const list = next[container];
          const oldIndex = list.indexOf(activeId);
          const newIndex = list.indexOf(overId);
          if (oldIndex !== newIndex) next = { ...next, [container]: arrayMove(list, oldIndex, newIndex) };
        }
      }
      const title = trip.items[activeId]?.title ?? "";
      undoable(trip.id, t("undo.moved", { title }), () => setContainers(trip.id, next));
    }
    updateDrag(null);
    setActive(null);
  };

  const onDragCancel = () => {
    updateDrag(null);
    setActive(null);
  };

  // Where a card can go without dragging it across the board.
  const { days, startDate } = trip;
  const choices = useMemo(
    () => days.map((d, i) => ({ id: d.id, label: tripDayTitle({ startDate, days }, i, lang) })),
    [days, startDate, lang],
  );

  const activeItem = active?.type === "item" ? trip.items[active.id] : undefined;
  const activeDayIndex = active?.type === "column" ? trip.days.findIndex((d) => RAIL + d.id === active.id) : -1;

  return (
    <DndContext
      accessibility={speech}
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      <div className="board">
        <DayRail {...props} today={today} ideasCount={containers[IDEAS]?.length ?? 0} />
        <div className="board-days" data-count={props.shown.length}>
          {props.lead}
          {props.shown.map((id) => {
            if (id === IDEAS) return <IdeasColumn key={id} {...props} choices={choices} itemIds={containers[IDEAS]} dragging={!!drag} />;
            const i = trip.days.findIndex((d) => d.id === id);
            if (i < 0) return null;
            const day = trip.days[i];
            return (
              <DayColumn
                key={day.id}
                {...props}
                choices={choices}
                dayIndex={i}
                isToday={i === today}
                itemIds={containers[day.id] ?? []}
                dragging={!!drag}
                night={nights[i]}
                rentals={rentals[i]}
                freeDay={freeDays.get(day.id)}
                rentalColors={rentalColors}
                nightColor={
                  nights[i]?.kind === "stay" ? themed(STAY_COLORS[staySlots.get(nights[i].colorKey)! % STAY_COLORS.length]) : undefined
                }
              />
            );
          })}
        </div>
      </div>
      <DragOverlay>
        {activeItem ? (
          <div className="item overlay">
            <div className="head">
              <span>{itemIcon(activeItem)}</span>
              <span className="title">{activeItem.title}</span>
            </div>
          </div>
        ) : activeDayIndex >= 0 ? (
          <div className="rail-day overlay">
            <span className="dot" style={{ background: themed(dayColor(activeDayIndex)) }} />
            <strong>
              {t("board.dayItems", { day: activeDayIndex + 1, n: trip.days[activeDayIndex].itemIds.length })}
            </strong>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

/**
 * The trip's days, one line each. How much it says depends on the room the map leaves (CSS container
 * queries): the day and a line about it, the day and a shorter line, or only the date.
 */
function DayRail(props: BoardProps & { today?: number; ideasCount: number }) {
  const { trip } = props;
  const t = useT();
  const addDay = useStore((s) => s.addDay);
  return (
    <nav className="rail" aria-label={t("board.railTitle")}>
      <div className="rail-head">
        <span>{t("board.railTitle")}</span>
        <span className="rail-hint">{t("board.railHint")}</span>
      </div>
      <SortableContext items={trip.days.map((d) => RAIL + d.id)} strategy={verticalListSortingStrategy}>
        {trip.days.map((day, i) => (
          <RailDay key={day.id} {...props} dayIndex={i} isToday={i === props.today} />
        ))}
      </SortableContext>
      {/* Right under the last day: that is where the new one appears. */}
      <button
        className="rail-add"
        onClick={() => {
          undoable(trip.id, t("undo.dayAdded", { day: trip.days.length + 1 }), () => addDay(trip.id));
          const added = useStore.getState().trips[trip.id]?.days.at(-1);
          if (added) props.onShow(added.id, "only");
        }}
        title={t("board.addDay")}
      >
        <Icon name="plus" size={14} />
        <span className="rail-text">{t("board.addDay")}</span>
      </button>
      <div className="rail-sep" />
      <RailIdeas {...props} />
      {props.tools?.length ? (
        <>
          <div className="rail-sep" />
          {props.tools.map((tool) => (
            <button
              key={tool.key}
              className={`rail-day rail-tool${tool.attention ? " attention" : ""}`}
              title={tool.detail ? `${tool.label} · ${tool.detail}` : tool.label}
              onClick={tool.onOpen}
            >
              <Icon name={tool.icon} />
              <span className="rail-text">
                <strong>{tool.label}</strong>
                {tool.detail && <small>{tool.detail}</small>}
              </span>
            </button>
          ))}
        </>
      ) : null}
      <p className="rail-tip">{t("board.railDrop")}</p>
    </nav>
  );
}

function RailDay({
  trip,
  timelines,
  shown,
  warnCounts,
  onShow,
  dayIndex,
  isToday,
}: BoardProps & { dayIndex: number; isToday: boolean }) {
  const t = useT();
  const lang = useLang();
  const day = trip.days[dayIndex];
  const tl = timelines[dayIndex];
  const { setNodeRef, attributes, listeners, transform, transition, isDragging, isOver, active } = useSortable({
    id: RAIL + day.id,
    data: { type: "column" },
  });
  // Enter and Space open the day; moving it by keyboard is in the day's menu.
  const { onKeyDown: _keyboardDrag, ...pointer } = listeners ?? {};
  void _keyboardDrag;
  const date = tl?.date;
  const title = [t("common.day", { day: dayIndex + 1 }), date && formatDayLabel(date, lang)].filter(Boolean).join(" · ");
  const summary = daySummary(trip, dayIndex, tl, lang);
  const warn = warnCounts[dayIndex] ?? 0;
  const open = shown.includes(day.id);
  const cardOver = isOver && active?.data.current?.type !== "column";
  return (
    <button
      ref={setNodeRef}
      {...attributes}
      {...pointer}
      aria-pressed={open}
      className={`rail-day${open ? " open" : ""}${isToday ? " today" : ""}${cardOver ? " drop" : ""}${isDragging ? " dragging" : ""}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      title={`${title}${day.label ? ` · ${day.label}` : ""}\n${summary}\n${t("board.railDayHint")}`}
      onClick={(e) => onShow(day.id, showHow(e))}
    >
      <span className="dot" style={{ background: themed(dayColor(dayIndex)) }} />
      <span className="rail-chip" aria-hidden>
        <small>{date ? date.toLocaleDateString(LOCALE[lang], { weekday: "short", timeZone: "UTC" }) : ""}</small>
        <strong>{date ? date.getUTCDate() : dayIndex + 1}</strong>
      </span>
      <span className="rail-text">
        {date ? (
          // The date first and the weekday after it, quieter: a narrow rail cuts the weekday, never the date.
          <strong>
            <span className="rail-num">{dayIndex + 1}</span>
            {date.toLocaleDateString(LOCALE[lang], { day: "numeric", month: "short", timeZone: "UTC" })}{" "}
            <span className="rail-weekday">{date.toLocaleDateString(LOCALE[lang], { weekday: "short", timeZone: "UTC" })}</span>
          </strong>
        ) : (
          <strong>{title}</strong>
        )}
        <small>{summary}</small>
      </span>
      {warn > 0 && (
        <span className="rail-warn" title={t("board.railWarnings", { n: warn })}>
          {warn}
        </span>
      )}
    </button>
  );
}

function RailIdeas({ shown, onShow, ideasCount }: BoardProps & { ideasCount: number }) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: RAIL + IDEAS, data: { type: "rail" } });
  const open = shown.includes(IDEAS);
  return (
    <button
      ref={setNodeRef}
      aria-pressed={open}
      className={`rail-day rail-ideas${open ? " open" : ""}${isOver ? " drop" : ""}`}
      title={`${t("common.ideas")} · ${ideasCount}`}
      onClick={(e) => onShow(IDEAS, showHow(e) === "range" ? "toggle" : showHow(e))}
    >
      <Icon name="bulb" />
      <span className="rail-chip" aria-hidden>
        <strong>{ideasCount}</strong>
      </span>
      <span className="rail-text">
        <strong>
          {t("common.ideas")} · {ideasCount}
        </strong>
      </span>
    </button>
  );
}

function IdeasColumn(props: BoardProps & { itemIds: string[]; dragging: boolean; choices: DayChoice[] }) {
  const t = useT();
  const { setNodeRef } = useDroppable({ id: COL + IDEAS, data: { type: "container" } });
  const { days } = props.trip;
  return (
    <section ref={setNodeRef} className="column">
      <div className="column-head">
        <Icon name="bulb" />
        <h2 className="grow">{t("board.ideasTitle")}</h2>
        <button className="btn small ai" onClick={() => props.onSuggest(IDEAS)}>
          <Icon name={props.ai ? "spark" : "search"} size={13} />
          {t(props.ai ? "board.suggest" : "board.nearby")}
        </button>
        <button className="icon-btn accent" aria-label={t("board.addCard")} title={t("board.addCard")} onClick={() => props.onAdd(IDEAS)}>
          <Icon name="plus" />
        </button>
        {props.shown.length > 1 && (
          <button className="icon-btn" aria-label={t("board.closeDay")} title={t("board.closeDay")} onClick={() => props.onHide(IDEAS)}>
            <Icon name="close" size={15} />
          </button>
        )}
      </div>
      <ColumnBody {...props} empty={days.length ? t("board.ideasEmpty") : <EmptyTrip {...props} />}>
        <SortableContext items={props.itemIds} strategy={verticalListSortingStrategy}>
          {props.itemIds.map((id) =>
            props.trip.items[id] ? <SortableItem key={id} item={props.trip.items[id]} {...props} toDays={props.choices} /> : null,
          )}
        </SortableContext>
      </ColumnBody>
    </section>
  );
}

function DayColumn(
  props: BoardProps & {
    dayIndex: number;
    isToday: boolean;
    itemIds: string[];
    dragging: boolean;
    choices: DayChoice[];
    night?: Night;
    nightColor?: string;
    rentals?: RentalDay[];
    rentalColors: Map<string, string>;
    /** Ideas near this day, when it has time to spare. */
    freeDay?: FreeDay;
  },
) {
  const { trip, dayIndex, timelines } = props;
  const t = useT();
  const lang = useLang();
  const day = trip.days[dayIndex];
  const tl = timelines[dayIndex];
  const updateDay = useStore((s) => s.updateDay);
  const removeDay = useStore((s) => s.removeDay);
  const moveDay = useStore((s) => s.moveDay);
  const shiftDay = (by: number) =>
    undoable(trip.id, t("undo.dayMoved", { day: dayIndex + 1, to: dayIndex + 1 + by }), () =>
      moveDay(trip.id, dayIndex, dayIndex + by),
    );
  const { setNodeRef } = useDroppable({ id: COL + day.id, data: { type: "container" } });
  const entries = new Map(tl?.entries.map((e) => [e.itemId, e]));
  const split = isSplitDay(tl);
  const picked = usePerson(trip);
  const person = split ? picked : undefined;
  const mine = tl && dayFor(tl, person);
  const located = day.itemIds.filter((id) => trip.items[id]?.location).length;
  const fixed = fixedDayStart(mine);
  const cost = props.budget?.byDay[dayIndex];
  const travel = mine && Math.round(mine.travelMin) > 0 ? formatDuration(mine.travelMin, lang) : "";

  // Kept in place while a card is dragged: without them the list would jump up and leave the card behind the cursor.
  const hidden = props.dragging ? ({ visibility: "hidden" } as const) : undefined;
  return (
    <section ref={setNodeRef} className={`column${props.isToday ? " today" : ""}`}>
      <div className="column-head">
        <span className="day-dot" style={{ background: themed(dayColor(dayIndex)) }} />
        <div className="grow day-title">
          <h2>
            {/* A narrow column breaks the line after the dot, not under the buttons. */}
            <span className="nowrap">
              {t("common.day", { day: dayIndex + 1 })}
              {tl?.date && " ·"}
            </span>
            {tl?.date && <> <span className="nowrap">{formatDayLabel(tl.date, lang)}</span></>}
            {day.label && <span className="day-label"> · {day.label}</span>}
          </h2>
        </div>
        <button className="icon-btn accent" aria-label={t("board.addCard")} title={t("board.addCard")} onClick={() => props.onAdd(day.id)}>
          <Icon name="plus" />
        </button>
        <Menu
          label={t("board.dayMenu")}
          className="icon-btn"
          button={<Icon name="more" />}
          entries={[
            { label: t(props.ai ? "board.suggest" : "board.nearby"), onSelect: () => props.onSuggest(day.id) },
            {
              label: t("board.optimize"),
              hint: t(split ? "participants.noOptimize" : located < 2 ? "board.needsTwo" : "board.bestOrder"),
              disabled: split || located < 2,
              onSelect: () => props.onOptimize(day.id),
            },
            dayIndex > 0 && { label: t("board.moveEarlier"), onSelect: () => shiftDay(-1) },
            dayIndex < trip.days.length - 1 && { label: t("board.moveLater"), onSelect: () => shiftDay(1) },
            // A dated trip keeps at least one day; an early plan can go back to Ideas only.
            (trip.days.length > 1 || !trip.startDate) && {
              label: t("board.removeDay"),
              hint: t("board.removeDayTitle"),
              danger: true,
              // No "are you sure?": its cards go to Ideas, and Undo brings the day back.
              onSelect: () => undoable(trip.id, t("undo.dayRemoved", { day: dayIndex + 1 }), () => removeDay(trip.id, day.id)),
            },
          ]}
        />
        {props.shown.length > 1 && (
          <button className="icon-btn" aria-label={t("board.closeDay")} title={t("board.closeDay")} onClick={() => props.onHide(day.id)}>
            <Icon name="close" size={15} />
          </button>
        )}
        {/* Under the buttons too: a narrow column needs its whole width. */}
        <div className="day-sub">
          {props.isToday && <span className="today-badge">{t("board.today")}</span>}
          <div className="facts">
            {fixed ? (
              <span title={t("board.startsFixed")}>
                {t("board.starts")} {formatHm(fixed.start)}
              </span>
            ) : (
              <label title={t("board.dayStarts")}>
                {t("board.starts")}{" "}
                <input
                  type="time"
                  className="quiet-time"
                  value={day.startTime}
                  onChange={(e) => updateDay(trip.id, day.id, { startTime: e.target.value || "09:00" })}
                />
              </label>
            )}
            {travel && <span>{t("board.onRoad", { duration: travel })}</span>}
            {mine && mine.entries.length > 0 && <span>{t("board.ends", { time: formatHm(mine.endMin) })}</span>}
            {mine?.back && <span>{t("board.backAtStay", { time: formatHm(mine.back.end) })}</span>}
            {!!cost && (
              <span>
                <span className="day-cost" title={t("board.dayCost")}>
                  <Icon name="wallet" size={12} /> {formatMoney(cost, props.budget!.currency, lang)}
                </span>
              </span>
            )}
          </div>
          <DayWeather forecast={props.forecast.get(day.id)} />
          {split && <PersonSwitch trip={trip} person={person} />}
        </div>
      </div>
      {props.isToday && (
        <JournalPrompt
          trip={trip}
          dayId={day.id}
          now={new Date()}
          hasPhotos={!!props.vouchers.get(journalPhotosOf(day.id))?.length}
          onOpen={() => props.onJournal(dayIndex)}
        />
      )}
      <WeatherAlert trip={trip} day={day} timelines={props.timelines} forecasts={props.forecast} />
      {props.rentals?.filter((r) => r.phase !== "pickup").map((r) => (
        <RentalStrip key={r.rental.id} rental={r} color={props.rentalColors.get(r.rental.id)} onReveal={props.onReveal} />
      ))}
      <ColumnBody {...props} empty={t(trip.ideas.length ? "board.dayEmptyIdeas" : "board.dayEmpty")}>
        {tl?.base && props.itemIds.length > 0 && (
          <div className="start-from" style={hidden}>
            {t("board.from", { place: tl.base.title })}
            {tl.base.stay?.checkOut && leavesForGood(trip, dayIndex, tl.base) && ` · ${t("board.checkOutToday", { time: tl.base.stay.checkOut })}`}
          </div>
        )}
        <SortableContext items={props.itemIds} strategy={verticalListSortingStrategy}>
          {split && tl && (
            <SplitPlan
              trip={trip}
              timeline={tl}
              itemIds={props.itemIds}
              person={person}
              dragging={props.dragging}
              card={(id, entry) => trip.items[id] && <SortableItem key={id} item={trip.items[id]} entry={entry} {...props} />}
              leg={(way) => <LegRow {...legView(trip, way, lang)} />}
            />
          )}
          {!split && props.itemIds.map((id) => {
            const item = trip.items[id];
            if (!item) return null;
            const entry = entries.get(id);
            return (
              <div key={id}>
                {entry?.fromId && (
                  <div style={hidden}>
                    <LegRow {...legView(trip, entry, lang)} />
                  </div>
                )}
                <SortableItem item={item} entry={entry} {...props} />
              </div>
            );
          })}
        </SortableContext>
        {mine?.back && (
          <div className="way-back" style={hidden}>
            {waysOf({ entries: [], back: mine.back }).map((way) =>
              way.who && !person ? (
                <div key={way.fromId} className="person-leg">
                  <Avatars trip={trip} who={way.who} />
                  <LegRow {...legView(trip, way, lang)} />
                </div>
              ) : (
                <LegRow key={way.fromId} {...legView(trip, way, lang)} />
              ),
            )}
            <div className="start-from">{t("board.backTo", { place: trip.items[mine.back.itemId]?.title ?? "" })}</div>
          </div>
        )}
      </ColumnBody>
      {props.freeDay && !props.dragging && <IdeasNearby trip={trip} free={props.freeDay} dayId={day.id} />}
      {props.night && <NightStrip night={props.night} color={props.nightColor} dayId={day.id} dated={!!trip.startDate} {...props} />}
    </section>
  );
}

/** Ideas near a day with time to spare, each a click away from the day. */
function IdeasNearby({ trip, free, dayId }: { trip: Trip; free: FreeDay; dayId: string }) {
  const t = useT();
  const moveItem = useStore((s) => s.moveItem);
  return (
    <div className="ideas-nearby">
      <div className="small"><Icon name="bulb" size={13} /> {t("board.ideasNearby", { n: free.ideas.length })}</div>
      {free.ideas.map(({ item, km }) => (
        <div key={item.id} className="row small">
          <span className="grow">
            {itemIcon(item)} {item.title} <span className="muted">· {km < 1 ? "<1" : Math.round(km)} km</span>
          </span>
          <button className="btn small" title={t("board.moveHereTitle")} onClick={() => undoable(trip.id, t("undo.moved", { title: item.title }), () => moveItem(trip.id, item.id, dayId))}
          >
            {t("board.moveHere")}
          </button>
        </div>
      ))}
    </div>
  );
}

/** Where the night after this day is spent: the stay (coloured per hotel), an overnight trip, or a gap. */
function NightStrip({
  night,
  color,
  dayId,
  onReveal,
  onAdd,
  dated,
}: BoardHandlers & { night: Night; color?: string; dayId: string; dated: boolean }) {
  const t = useT();
  if (night.kind === "end") return null;
  if (night.kind === "transport") {
    return (
      <div className="night-strip muted">
        <span className="grow">{t("board.overnight", { title: night.item.title })}</span>
      </div>
    );
  }
  if (night.kind === "none") {
    return (
      // An undated day of an early plan doesn't need a bed yet: no warning colour.
      <div className={`night-strip ${dated ? "gap" : "muted"}`}>
        <span className="grow">{t("board.noStay")}</span>
        <button className="btn small" onClick={() => onAdd(dayId, "stay")}>
          {t("board.addStay")}
        </button>
      </div>
    );
  }
  const { stay, night: n, nights } = night;
  const checkOut = stay.stay?.checkOut ? t("board.checkOutBy", { time: stay.stay.checkOut }) : t("board.checkOut");
  // The first night's check-in is on the stay's card, in the same column.
  const detail = [nights === 1 ? t("board.oneNight") : t("board.nightOf", { n, nights }), n === nights && checkOut]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      className="night-strip stay"
      style={{ "--stay-color": color } as CSSProperties}
      title={t("board.showStay")}
      onClick={() => onReveal(stay.id)}
    >
      <span className="grow">
        <small>{detail}</small> · <strong>{stay.title}</strong>
      </span>
    </button>
  );
}

/** A car, scooter or bike you have on this day: picked up, in use, or going back. */
function RentalStrip({ rental: r, color, onReveal }: { rental: RentalDay; color?: string; onReveal: (id: string) => void }) {
  const t = useT();
  const { rental, phase, days, returnLabel } = r;
  const by = rental.rental?.returnTime ? t("board.by", { time: rental.rental.returnTime }) : "";
  const where = rental.rental?.returnPlace ? t("board.at", { place: rental.rental.returnPlace }) : "";
  const detail =
    phase === "pickup"
      ? t("board.pickUp", {
          time: rental.startTime ? ` ${rental.startTime}` : "",
          days: t("board.days", { n: days }),
          date: returnLabel,
          by,
        })
      : phase === "return"
        ? t("board.returnToday", { by, where })
        : t("board.rented", { date: returnLabel, by });
  return (
    <button
      className={`rental-strip ${phase}`}
      style={{ "--rental-color": color } as CSSProperties}
      title={t("board.showRental")}
      onClick={() => onReveal(rental.id)}
    >
      <span className="grow">
        <strong>{rental.title}</strong> · <small>{detail}</small>
      </span>
    </button>
  );
}

/** A trip with no days and no ideas has nothing to drop here: the ways to start instead. */
function EmptyTrip({ trip, onAdd, onOutline }: BoardProps) {
  const t = useT();
  const addDay = useStore((s) => s.addDay);
  return (
    <div className="stack">
      <span>{t("board.tripEmpty")}</span>
      <div className="row wrap empty-ways">
        <button className="btn" onClick={() => onAdd(IDEAS)}>
          <Icon name="pin" />
          {t("board.addPlace")}
        </button>
        <button className="btn" onClick={onOutline}>
          <Icon name="map" />
          {t("trip.outlineSketch")}
        </button>
        <button className="btn" onClick={() => undoable(trip.id, t("undo.dayAdded", { day: 1 }), () => addDay(trip.id))}>
          <Icon name="plus" />
          {t("board.addDay")}
        </button>
      </div>
    </div>
  );
}

function ColumnBody({ itemIds, empty, children }: { itemIds: string[]; empty: ReactNode; children: ReactNode }) {
  return <div className="column-body">{itemIds.length ? children : <div className="empty-drop">{empty}</div>}</div>;
}

function SortableItem(
  props: BoardHandlers & {
    trip: Trip;
    item: Item;
    entry?: TimelineEntry;
    warnings: Map<string, Issue[]>;
    vouchers: Map<string, VoucherInfo[]>;
    highlightId?: string;
    ai: boolean;
    toDays?: DayChoice[];
    choices: DayChoice[];
  },
) {
  const { item, entry, warnings, trip } = props;
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: item.id,
    data: { type: "item" },
  });
  // Enter and Space pick the card up only on the card itself, not on the buttons in it.
  const setCardRef = useCallback(
    (node: HTMLElement | null) => {
      setNodeRef(node);
      setActivatorNodeRef(node);
    },
    [setNodeRef, setActivatorNodeRef],
  );
  // Head for the card the way the plan travels there (as the phone's Navigate does).
  const mode = entry?.fromId ? getLeg(trip, entry.fromId, item.id).mode : defaultModeTo(trip, item.id);
  const nav = navigationUrl(item, mode);
  return (
    <div
      ref={setCardRef}
      style={{ transform: CSS.Translate.toString(transform), transition, padding: "3px 0" }}
      {...attributes}
      {...listeners}
    >
      <ItemCard
        item={item}
        holder={bookingHolder(trip, item)}
        vouchers={props.vouchers.get(item.id)}
        entry={entry}
        tripId={trip.id}
        issues={[...(entry?.issues ?? []), ...(warnings.get(item.id) ?? [])]}
        highlighted={props.highlightId === item.id}
        nav={nav}
        ghost={isDragging}
        ai={props.ai}
        toDays={props.toDays}
        choices={props.choices}
        who={participantsOf(trip, item)}
        prepOutdated={prepChanges(trip, item).length > 0}
        travellers={trip.travellers}
        onHighlight={props.onHighlight}
        onEdit={props.onEdit}
        onOpen={props.onOpen}
        onSuggest={props.onSuggest}
      />
    </div>
  );
}

/** A day an idea can be moved to, as its menu names it. */
interface DayChoice {
  id: string;
  label: string;
}

interface CardProps extends Pick<BoardHandlers, "onHighlight" | "onEdit" | "onOpen" | "onSuggest"> {
  tripId: string;
  item: Item;
  /** The card that holds its booking, when it shares one. */
  holder?: Item;
  vouchers?: VoucherInfo[];
  entry?: TimelineEntry;
  issues: Issue[];
  highlighted: boolean;
  /** Google Maps directions to the card. */
  nav?: string;
  ghost: boolean;
  ai: boolean;
  /** On an idea: the days it can be moved to from its menu. */
  toDays?: DayChoice[];
  /** The days a copy of the card can go to. */
  choices: DayChoice[];
  /** Who goes, when not everybody. */
  who?: string[];
  travellers: Trip["travellers"];
  /** The dive was prepared for an older version of the card. */
  prepOutdated: boolean;
}

const sameIssues = (a: Issue[], b: Issue[]) =>
  a.length === b.length &&
  a.every((x, i) => x.level === b[i].level && x.message === b[i].message && x.fix?.label === b[i].fix?.label);

/**
 * The timeline and warnings are rebuilt on every edit, so a card compares what it shows from them:
 * editing, highlighting or routing one card re-renders that card, not the whole board.
 */
function sameCard(a: CardProps, b: CardProps) {
  return (
    a.tripId === b.tripId &&
    a.prepOutdated === b.prepOutdated &&
    a.item === b.item &&
    a.holder === b.holder &&
    a.vouchers?.length === b.vouchers?.length &&
    a.vouchers?.[0] === b.vouchers?.[0] &&
    a.highlighted === b.highlighted &&
    a.nav === b.nav &&
    a.ghost === b.ghost &&
    a.ai === b.ai &&
    a.toDays === b.toDays &&
    a.choices === b.choices &&
    whoText(a, a.who) === whoText(b, b.who) &&
    a.onHighlight === b.onHighlight &&
    a.onEdit === b.onEdit &&
    a.onOpen === b.onOpen &&
    a.onSuggest === b.onSuggest &&
    a.entry?.start === b.entry?.start &&
    a.entry?.end === b.entry?.end &&
    a.entry?.fixed === b.entry?.fixed &&
    sameIssues(a.issues, b.issues)
  );
}

const ItemCard = memo(function ItemCard({
  tripId,
  item,
  holder,
  vouchers,
  entry,
  issues,
  highlighted,
  nav,
  ghost,
  ai,
  toDays,
  choices,
  who,
  travellers,
  prepOutdated,
  onHighlight,
  onEdit,
  onOpen,
  onSuggest,
}: CardProps) {
  const t = useT();
  const lang = useLang();
  const pin = placeUrl(item);
  // Shared: the provider and the status come from the card that holds the booking.
  const shared = holder?.booking ?? item.booking;
  const moveItem = useStore((s) => s.moveItem);
  const copyItem = useStore((s) => s.copyItem);
  const updateDay = useStore((s) => s.updateDay);
  const applyFix = (fix: IssueFix) =>
    undoable(tripId, fix.label, () => {
      if (fix.dayStart) updateDay(tripId, fix.dayStart.dayId, { startTime: fix.dayStart.time });
      if (fix.moveTo) moveItem(tripId, item.id, fix.moveTo.dayId);
    });
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  return (
    <article
      className={`item${highlighted ? " highlight" : ""}${ghost ? " ghost" : ""}${item.aiReason ? " ai-suggested" : ""}`}
      onClick={() => onHighlight(item.id)}
      id={`item-${item.id}`}
      onDoubleClick={() => onOpen(item.id)}
    >
      <div className="head">
        <span className="kind">
          <span aria-hidden>{itemIcon(item)}</span>{" "}
          <span className="kind-word">{item.transport?.kind ? t(`transportKind.${item.transport.kind}`) : t(`cardKind.${item.type}`)}</span>
          {who && <Avatars trip={{ travellers }} who={who} />}
        </span>
        <span className="tools">
          <button className="icon-btn" aria-label={t("common.edit")} title={t("common.edit")} onClick={stop(() => onEdit(item.id))}>
            <Icon name="edit" size={15} />
          </button>
          {ai && (
            <button className="icon-btn" aria-label={t("board.tips")} title={t("board.tips")} onClick={stop(() => onEdit(item.id, "tips"))}>
              <Icon name="bulb" size={15} />
            </button>
          )}
          {!!toDays?.length && (
            <span onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
              <Menu
                label={t("board.toDay")}
                className="icon-btn"
                button={<Icon name="open" size={15} />}
                entries={toDays.map((d) => ({
                  label: d.label,
                  onSelect: () => undoable(tripId, t("undo.moved", { title: item.title }), () => moveItem(tripId, item.id, d.id)),
                }))}
              />
            </span>
          )}
          <span onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
            <Menu
              label={t("board.copyToDay")}
              className="icon-btn"
              button={<Icon name="copy" size={15} />}
              entries={[...choices, { id: IDEAS, label: t("common.ideas") }].map((d) => ({
                label: d.label,
                onSelect: () => undoable(tripId, t("undo.copied", { title: item.title }), () => copyItem(tripId, item.id, d.id)),
              }))}
            />
          </span>
          {item.location && (
            <button
              className="icon-btn"
              aria-label={t("board.whatsNearby")}
              title={t("board.whatsNearby")}
              onClick={stop(() => onSuggest(IDEAS, item.id))}
            >
              <Icon name="search" size={15} />
            </button>
          )}
        </span>
        <button
          className="icon-btn show-details"
          aria-label={`${t("itemView.details")}: ${item.title}`}
          title={t("itemView.details")}
          onClick={stop(() => onOpen(item.id))}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Icon name="list" size={15} />
        </button>
        {pin && (
          <a
            className="icon-btn show-on-map"
            href={pin}
            target="_blank"
            rel="noreferrer"
            aria-label={t("phoneDay.showOnMap", { title: item.title })}
            title={t("phoneDay.showOnMap", { title: item.title })}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Icon name="pin" size={15} />
          </a>
        )}
        {nav && (
          <a
            className="icon-btn nav"
            href={nav}
            target="_blank"
            rel="noreferrer"
            aria-label={t("phoneDay.navigate", { title: item.title })}
            title={t("phoneDay.navigate", { title: item.title })}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Icon name="navigate" size={15} />
          </a>
        )}
      </div>
      <div className="title">{item.title}</div>
      <div className="meta">
        {entry && (
          <span title={t(entry.fixed ? "board.fixedStart" : "board.estimated")}>
            {entry.fixed ? <Icon name="lock" size={11} /> : "~"}
            {formatHm(entry.start)}–{endText(entry)}
            {entry.fixed && item.startUnsure && <span title={t("editor.startUnsure")}> (?)</span>}
          </span>
        )}
        {!entry && item.startTime && (
          <span>
            <Icon name="lock" size={11} /> {item.startTime}
          </span>
        )}
        {meetingText(item) && (
          <span className="meet" title={t("meeting.legend")}>
            🤝 {t("meeting.title")} {meetingText(item)}
          </span>
        )}
        {item.dive && (
          <span>
            {t("board.dives", { n: item.dive.dives })}
            {item.dive.maxDepthM ? ` · ${item.dive.maxDepthM} m` : ""} · {diveGas(item.dive)}
          </span>
        )}
        {item.dive?.prep && <DivePrepBadge prep={item.dive.prep} outdated={prepOutdated} />}
        {item.stay && <span>{t("board.nights", { n: item.stay.nights })}</span>}
        {item.stay?.checkIn && <span>{t("board.in", { time: item.stay.checkIn })}</span>}
        {item.stay?.checkOut && <span>{t("board.out", { time: item.stay.checkOut })}</span>}
        {item.rental && (
          <span>
            {t("board.days", { n: item.rental.days })}
            {item.rental.returnTime ? t("board.backAt", { time: item.rental.returnTime }) : ""}
          </span>
        )}
        {item.tour?.stops.length ? (
          <span title={t("board.pickUpAt", { place: item.location?.address ?? item.title })}>
            <Icon name="map" size={13} /> {item.tour.stops.map((s) => s.name).join(" → ")}
          </span>
        ) : null}
        {item.transport && (item.transport.from || item.transport.to) && !titleSaysRoute(item) && (
          <span title={item.transport.toLocation?.address && t("board.arrivesAt", { place: item.transport.toLocation.address })}>
            {`${item.transport.from || "?"} → ${item.transport.to || "?"}`}
          </span>
        )}
        {item.transport?.number && <span>{item.transport.number}</span>}
        {item.place?.rating && (
          <span>
            ★ {formatDecimal(item.place.rating, lang)}
            {item.place.userRatingCount ? ` (${item.place.userRatingCount})` : ""}
          </span>
        )}
        {holder && <span title={t("sharedBooking.partOf", { title: holder.title })}><Icon name="link" size={13} /> {holder.title}</span>}
        {shared?.provider && <span className="badge">{shared.provider}</span>}
        {item.booking?.onSite && (
          <span className="badge" title={t(item.booking.cash ? "board.onSiteCashTitle" : "board.onSiteTitle")}>
            <Icon name="wallet" size={12} /> {priceText(item.booking.onSite, lang)}
          </span>
        )}
        {shared?.status && <StatusChip status={shared.status} />}
        {vouchers && (
          <a
            className="badge"
            href={vouchers.length === 1 ? voucherUrl(vouchers[0]) : undefined}
            target="_blank"
            rel="noreferrer"
            title={vouchers.map((v) => v.name).join("\n")}
            onClick={(e) => {
              e.stopPropagation();
              if (vouchers.length > 1) onOpen(item.id);
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Icon name="ticket" size={12} /> {vouchers.length}
          </a>
        )}
        {!item.location && <span title={t("board.noLocation")}><Icon name="pin" size={13} />?</span>}
      </div>
      {item.aiReason && <div className="small muted"><Icon name="spark" size={13} /> {item.aiReason}</div>}
      {issues.map((i, n) => (
        <div key={n} className={`issue ${i.level}`}>
          <Icon name={i.level === "warn" ? "warn" : "info"} size={13} />
          <span>
            {i.message}
            {i.fix && (
              <>
                {" "}
                <button
                  className="issue-fix"
                  onClick={stop(() => applyFix(i.fix!))}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  {i.fix.label}
                </button>
              </>
            )}
          </span>
        </div>
      ))}
    </article>
  );
}, sameCard);

const GMAPS_MODE: Partial<Record<TravelMode, string>> = {
  DRIVE: "driving",
  TWO_WHEELER: "driving",
  WALK: "walking",
  BICYCLE: "bicycling",
  TRANSIT: "transit",
};

/**
 * What a leg row shows, as plain values: the row is memoised on them, so it re-renders only when its
 * own leg changes, not on every edit of the trip.
 */
function legView(trip: Trip, entry: Way, lang: Lang) {
  const from = trip.items[entry.fromId!];
  const to = trip.items[entry.itemId];
  if (!from || !to) return { tripId: trip.id };
  const leg = getLeg(trip, from.id, to.id);
  const origin = leavesFrom(from);
  const target = headsFor(to);
  const failed = isRoutable(leg.mode) && !!origin && !!target && leg.error?.key === routeKey(leg.mode, origin, target);
  return {
    tripId: trip.id,
    legKey: legKey(from.id, to.id),
    mode: leg.mode,
    manualMin: leg.manualMin,
    fresh: freshRoute(trip, from, to),
    distance: legDistance(trip, from, to, lang),
    error: failed ? leg.error?.message : undefined,
    failed,
    legMin: entry.legMin,
    leaveBy: entry.leaveBy,
    exitMin: entry.exitMin,
    directions:
      origin && target && GMAPS_MODE[leg.mode]
        ? `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${target.lat},${target.lng}&travelmode=${GMAPS_MODE[leg.mode]}`
        : undefined,
  };
}

const LegRow = memo(function LegRow({
  tripId,
  legKey: key,
  mode,
  manualMin,
  fresh,
  distance,
  error,
  failed,
  legMin,
  leaveBy,
  exitMin,
  directions,
}: {
  tripId: string;
  legKey?: string;
  mode?: Leg["mode"];
  manualMin?: number;
  fresh?: RouteResult;
  distance?: string;
  error?: string;
  failed?: boolean;
  legMin?: number;
  leaveBy?: number;
  exitMin?: number;
  directions?: string;
}) {
  const t = useT();
  const lang = useLang();
  const setLeg = useStore((s) => s.setLeg);
  if (!key || !mode) return null;
  const routed = isRoutable(mode);

  return (
    <div className="leg" onPointerDown={(e) => e.stopPropagation()}>
      <select
        value={mode}
        onChange={(e) => setLeg(tripId, key, { mode: e.target.value as TravelMode, auto: false })}
        aria-label={t("board.howThere")}
      >
        {[...ROUTABLE_MODES, ...MANUAL_MODES].map((m) => (
          <option key={m} value={m}>
            {t(`mode.${m}`)}
          </option>
        ))}
      </select>
      {!routed ? (
        <>
          <input
            type="number"
            min={0}
            placeholder={t("common.min")}
            value={manualMin ?? ""}
            onChange={(e) => setLeg(tripId, key, { manualMin: e.target.value === "" ? undefined : Number(e.target.value) })}
            aria-label={t("board.durationMin")}
          />
          <span>{t("common.min")}</span>
        </>
      ) : fresh ? (
        <span>
          {formatDuration(fresh.durationSec / 60, lang)}{distance && ` · ${distance}`}
        </span>
      ) : failed ? (
        <span title={error}>
          {t("board.noRoute")}
          {legMin != null ? ` · ~${formatDuration(legMin, lang)}` : ""}
        </span>
      ) : legMin != null ? (
        <span title={t("board.straightLine")}>~{formatDuration(legMin, lang)}{distance && ` · ${distance}`}</span>
      ) : (
        <span>{t("board.addLocations")}</span>
      )}
      {exitMin !== undefined && <span>{t("board.exitAirport", { duration: formatDuration(exitMin, lang) })}</span>}
      {leaveBy !== undefined && <LeaveBy at={leaveBy} />}
      {directions && (
        <a className="leg-route" href={directions} target="_blank" rel="noreferrer" title={t("board.directions")}>
          {t("board.routeLink")} ↗
        </a>
      )}
      {fresh?.transit?.length ? <TransitRoute route={fresh} /> : null}
    </div>
  );
});

/** The lines of a public-transport leg as coloured chips; opens to the rides with their stops and times. */
function TransitRoute({ route }: { route: RouteResult }) {
  const t = useT();
  const lang = useLang();
  return (
    <details className="transit">
      <summary>
        {route.transit!.map((s, i) => (
          <span
            key={i}
            className="transit-line"
            style={s.color ? { background: s.color, color: s.textColor ?? "#fff" } : undefined}
            title={`${s.from} → ${s.to}`}
          >
            {vehicleIcon(s.vehicle)} {s.line}
          </span>
        ))}
        {route.walkMin ? <span>🚶 {t("time.min", { n: route.walkMin })}</span> : null}
      </summary>
      <ol>
        {route.transit!.map((s, i) => (
          <li key={i}>
            {transitStepLine(s, lang)}
            {s.headsign ? t("board.towards", { stop: s.headsign }) : ""}
          </li>
        ))}
      </ol>
      {route.at && (
        <div className="muted">
          {route.at.startsWith("by ")
            ? t("board.timetableBy", { at: route.at.slice(3) })
            : t("board.timetableFor", { at: route.at })}
          {route.sampledOn && t("board.sampled", { date: route.sampledOn })}
        </div>
      )}
    </details>
  );
}
