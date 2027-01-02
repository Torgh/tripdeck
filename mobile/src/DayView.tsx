import { StatusChip } from "@/components/StatusChip";
import { useState } from "react";
import { DayWeather, WeatherAlert } from "@/components/DayWeather";
import { prepChanges, prepLabel } from "@/lib/divePrep";
import { DiveLog, hasDiveLog } from "@/components/DiveLog";
import { PrepFirstNote, PrepOutdated } from "@/components/DivePrep";
import { Icon } from "@/components/Icon";
import { LeaveBy } from "@/components/LeaveBy";
import type { DayForecast } from "@/lib/forecast";
import type { FreeDay } from "@/lib/ideaFit";
import { navigationUrl, placeUrl } from "@/lib/itinerary";
import type { RentalDay } from "@/lib/rentals";
import { priceText } from "@/lib/money";
import { defaultModeTo, rentalSummary } from "@/lib/rentals";
import type { Night } from "@/lib/stays";
import { useStore } from "@/lib/store";
import { undoable } from "@/lib/undo";
import { formatDayLabel, formatDuration, formatHm } from "@/lib/time";
import { beThereBy, endText, fixedDayStart, freshRoute, getLeg, leavesForGood, legDistance, type DayTimeline, type Issue, type IssueFix, type TimelineEntry } from "@/lib/timeline";
import { vehicleIcon } from "@/lib/transit";
import {
  meetingText,
  diveGas,
  divePrepUrl,
  IDEAS,
  isRoutable,
  itemIcon,
  legKey,
  MANUAL_MODES,
  ROUTABLE_MODES,
  type ContainerId,
  type Item,
  type TravelMode,
  type Trip,
} from "@/lib/types";
import { dayFor, isSplitDay, participantsOf, waysOf, type Way } from "@/lib/participants";
import { Avatars, PersonSwitch, SplitPlan } from "@/components/People";
import { usePerson } from "@/lib/usePerson";
import { useLang, useT } from "@/lib/useLang";
import type { Lang, T } from "@/lib/i18n";
import { useAttach } from "./attachments";
import { SortableList, SortableRow, type DragHandle } from "./Sortable";
import { bookingHolder, withSharedBooking } from "@/lib/sharedBooking";
import { titleSaysRoute } from "@/lib/types";
import { hasWidget } from "./widget";
import { Hint } from "./Hint";

/** What can be changed from the plan; the dialogs and menus themselves are in TripScreen. */
export interface PlanActions {
  onEdit: (itemId: string) => void;
  /** The card's menu: move, what's nearby, delete. */
  onMenu: (itemId: string) => void;
  onAddStay: () => void;
  onDayMenu: () => void;
  /** A card is being dragged, so the touch is not a swipe to another day. */
  onDragStart: () => void;
}

interface DayProps extends PlanActions {
  trip: Trip;
  timeline: DayTimeline;
  warnings: Map<string, Issue[]>;
  night: Night;
  rentals: RentalDay[];
  isToday: boolean;
  /** Today's next card (not over yet): shown first-class, with big Navigate and Voucher buttons. */
  nextId?: string;
  /** Today is over: tomorrow's first card, shown at the top with when to set off. */
  tomorrow?: TimelineEntry;
  onTomorrow?: () => void;
  /** In the evening: how the day was. */
  prompt?: React.ReactNode;
  /** The card picked on the map (or tapped here), highlighted in the list. */
  highlightId?: string;
  onSelect: (itemId: string) => void;
  /** What the day's bookings cost, in the trip's budget currency. */
  spent?: string;
  /** Cash to have on you for the day's cash-only payments on site: "600 MXN". */
  cash?: string;
  forecasts: Map<string, DayForecast>;
  /** Every day's timeline, for what one day means for another. */
  timelines: DayTimeline[];
  /** Ideas near this day, when it has time to spare. */
  free?: FreeDay;
}

/** Puts a day (or Ideas) in the order its cards were dragged to. */
function useReorder(trip: Trip, container: ContainerId) {
  const t = useT();
  const setOrder = useStore((s) => s.setContainerOrder);
  return (id: string, order: string[]) =>
    undoable(trip.id, t("undo.moved", { title: trip.items[id]?.title ?? "" }), () => setOrder(trip.id, container, order));
}

export function DayView({
  trip,
  timeline: whole,
  warnings,
  night,
  rentals,
  isToday,
  nextId,
  tomorrow,
  onTomorrow,
  prompt,
  highlightId,
  onSelect,
  spent,
  cash,
  free,
  forecasts,
  timelines,
  ...actions
}: DayProps) {
  const t = useT();
  const lang = useLang();
  const split = isSplitDay(whole);
  const picked = usePerson(trip);
  const person = split ? picked : undefined;
  const timeline = dayFor(whole, person);
  const { dayIndex, base, entries } = timeline;
  // Rentals picked up today have their own card; the others are reminders.
  const ongoing = rentals.filter((r) => r.phase !== "pickup");
  const leaving = base && leavesForGood(trip, dayIndex, base);
  const first = tomorrow && trip.items[tomorrow.itemId];
  const day = trip.days[dayIndex];
  const forecast = forecasts.get(day.id);
  const fixed = fixedDayStart(timeline);
  const reorder = useReorder(trip, day.id);
  const updateDay = useStore((s) => s.updateDay);
  const moveItem = useStore((s) => s.moveItem);
  const cardOf = (entry: TimelineEntry, handle: DragHandle) => {
    const item = trip.items[entry.itemId];
    return (
      item && (
        <ItemCard
          handle={handle}
          {...actions}
          trip={trip}
          item={item}
          dayIndex={dayIndex}
          timelines={timelines}
          entry={entry}
          lang={lang}
          issues={[...entry.issues, ...(warnings.get(item.id) ?? [])]}
          highlighted={item.id === highlightId}
          next={item.id === nextId}
          onSelect={onSelect}
        />
      )
    );
  };

  return (
    <>
      {tomorrow && first && (
        <button className="card tomorrow" onClick={onTomorrow}>
          <span className="next-label">{t("phoneDay.tomorrowLabel")}</span>
          <span className="card-title">
            <span aria-hidden>{itemIcon(first)}</span> {first.title}
          </span>
          <span className="muted small">
            {[
              t(tomorrow.fixed ? "phoneDay.tomorrowAt" : "phoneDay.tomorrowFrom", { time: formatHm(tomorrow.start) }),
              meetingText(first) && `${t("meeting.title")} ${meetingText(first)}`,
              tomorrow.fromId &&
                tomorrow.legMin != null &&
                tomorrow.legMin >= 1 &&
                t("phoneDay.tomorrowLeave", { time: formatHm((tomorrow.due ?? beThereBy(first) ?? tomorrow.start) - tomorrow.legMin) }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span className="tomorrow-go" aria-hidden>
            ›
          </span>
        </button>
      )}
      {prompt}
      <div className="day-head">
        <h2>
          {t("common.day", { day: dayIndex + 1 })}
          {timeline.date && ` · ${formatDayLabel(timeline.date, lang)}`}
          {trip.days[dayIndex]?.label && ` · ${trip.days[dayIndex].label}`}
        </h2>
        {isToday && <span className="badge">{t("phoneDay.today")}</span>}
        <button className="icon-btn day-menu" aria-label={t("board.dayMenu")} onClick={actions.onDayMenu}>
          <Icon name="more" size={20} />
        </button>
        {fixed ? (
          <span className="muted small">
            {t("board.starts")} {formatHm(fixed.start)}
          </span>
        ) : (
        <label className="day-start muted small">
          {t("board.starts")}
          <input
            type="time"
            value={day.startTime}
            aria-label={t("board.dayStarts")}
            onChange={(e) => updateDay(trip.id, day.id, { startTime: e.target.value || "09:00" })}
          />
        </label>
        )}
        {forecast && (
          <span className="small">
            <DayWeather forecast={forecast} />
          </span>
        )}
        {timeline.back && <span className="muted small">{t("board.backAtStay", { time: formatHm(timeline.back.end) })}</span>}
        {spent && <span className="muted small"><Icon name="wallet" size={13} /> {spent}</span>}
        {cash && <span className="small"><Icon name="wallet" size={13} /> {t("phoneDay.cash", { amount: cash })}</span>}
      </div>

      {split && <PersonSwitch trip={trip} person={person} />}
      <WeatherAlert trip={trip} day={day} timelines={timelines} forecasts={forecasts} />
      {base && (
        <div className="strip stay">
          🏨 {t(leaving ? "phoneDay.checkOut" : "phoneDay.wakingUp")} <b>{base.title}</b>
          {leaving && base.stay?.checkOut && t("phoneDay.by", { time: base.stay.checkOut })}
        </div>
      )}
      {ongoing.map((r) => (
        <div key={r.rental.id} className="strip rental">
          {itemIcon(r.rental)} {t(`vehicle.${r.rental.rental?.vehicle ?? "car"}`)}
          {r.rental.booking?.provider && <> · {r.rental.booking.provider}</>}
          {r.phase === "return" ? (
            <>
              {" "}
              ·{" "}
              <b>
                {t("phoneDay.returnToday")}
                {r.rental.rental?.returnTime && t("phoneDay.by", { time: r.rental.rental.returnTime })}
              </b>
              {(r.rental.rental?.returnPlace || r.rental.location?.address) &&
                t("phoneDay.at", { place: r.rental.rental?.returnPlace ?? r.rental.location?.address ?? "" })}
            </>
          ) : (
            t("phoneDay.back", { date: r.returnLabel })
          )}
        </div>
      ))}

      {entries.length === 0 && (
        <p className="empty muted">
          {t("phoneDay.nothing")} {t("phoneDay.empty")}
        </p>
      )}

      <SortableList ids={day.itemIds} nameOf={(id) => trip.items[id]?.title ?? ""} onStart={actions.onDragStart} onMove={reorder}>
        {split && (
          <SplitPlan
            list
            trip={trip}
            timeline={whole}
            itemIds={day.itemIds}
            person={person}
            leg={(way) => <LegRow trip={trip} entry={way} />}
            card={(id, entry) =>
              entry && (
                <SortableRow key={id} id={id}>
                  {(handle) => cardOf(entry, handle)}
                </SortableRow>
              )
            }
          />
        )}
        {!split && entries.map((entry) => {
          const item = trip.items[entry.itemId];
          if (!item) return null;
          return (
            <SortableRow key={entry.itemId} id={entry.itemId}>
              {(handle) => (
                <>
              {/* Under a minute there is nothing to say; without a time there is something to fill in. */}
              {entry.fromId && (entry.legMin == null || entry.legMin >= 1) && (
                <LegRow trip={trip} entry={entry} />
              )}
              {cardOf(entry, handle)}
                </>
              )}
            </SortableRow>
          );
        })}
      </SortableList>
      {timeline.back && (
        <>
          {waysOf({ entries: [], back: timeline.back }).map((way) =>
            way.who && !person ? (
              <div key={way.fromId} className="person-leg">
                <Avatars trip={trip} who={way.who} />
                <LegRow trip={trip} entry={way} />
              </div>
            ) : (
              <LegRow key={way.fromId} trip={trip} entry={way} />
            ),
          )}
          <p className="way-back muted small">{t("board.backTo", { place: trip.items[timeline.back.itemId]?.title ?? "" })}</p>
        </>
      )}

      {free && (
        <div className="strip free">
          <div className="small"><Icon name="bulb" size={13} /> {t("board.ideasNearby", { n: free.ideas.length })}</div>
          {free.ideas.map(({ item, km }) => (
            <div key={item.id} className="free-idea">
              <span className="grow">
                {itemIcon(item)} {item.title} <span className="muted small">· {km < 1 ? "<1" : Math.round(km)} km</span>
              </span>
              <button
                className="btn small"
                aria-label={`${t("board.moveHereTitle")}: ${item.title}`}
                onClick={() => undoable(trip.id, t("undo.moved", { title: item.title }), () => moveItem(trip.id, item.id, day.id))}
              >
                {t("board.moveHere")}
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="strip night">
        <span className="grow">
          <Icon name={night.kind === "end" ? "check" : "moon"} size={14} /> {nightLabel(night, t)}
        </span>
        {night.kind === "none" && (
          <button className="btn small" onClick={actions.onAddStay}>
            {t("board.addStay")}
          </button>
        )}
      </div>
      {/* After the plan: it is about something else. */}
      {isToday && hasWidget() && <Hint id="widget" text={t("hint.widget")} />}
    </>
  );
}

export function IdeasView({
  trip,
  highlightId,
  onSelect,
  ...actions
}: {
  trip: Trip;
  highlightId?: string;
  onSelect: (itemId: string) => void;
} & PlanActions) {
  const t = useT();
  const lang = useLang();
  const reorder = useReorder(trip, IDEAS);
  return (
    <>
      <div className="day-head">
        <h2>{t("common.ideas")}</h2>
        <span className="muted small">{t("phoneDay.notScheduled")}</span>
      </div>
      {trip.ideas.length === 0 && <p className="empty muted">{t("phoneDay.ideasEmpty")}</p>}
      <SortableList ids={trip.ideas} nameOf={(id) => trip.items[id]?.title ?? ""} onStart={actions.onDragStart} onMove={reorder}>
        {trip.ideas.map((id) => {
          const item = trip.items[id];
          return item ? (
            <SortableRow key={id} id={id}>
              {(handle) => (
                <ItemCard
                  handle={handle}
                  {...actions}
                  trip={trip}
                  item={item}
                  dayIndex={-1}
                  lang={lang}
                  issues={[]}
                  highlighted={item.id === highlightId}
                  onSelect={onSelect}
                />
              )}
            </SortableRow>
          ) : null;
        })}
      </SortableList>
    </>
  );
}

function nightLabel(night: Night, t: T): string {
  switch (night.kind) {
    case "stay":
      return `${night.stay.title}${night.nights > 1 ? t("phoneDay.nightOf", { n: night.night, nights: night.nights }) : ""}`;
    case "transport":
      return t("phoneDay.overnight", { title: night.item.title });
    case "none":
      return t("phoneDay.noStay");
    case "end":
      return t("phoneDay.lastDay");
  }
}

function LegRow({ trip, entry }: { trip: Trip; entry: Way }) {
  const t = useT();
  const lang = useLang();
  const setLeg = useStore((s) => s.setLeg);
  const { mode, manualMin } = getLeg(trip, entry.fromId!, entry.itemId);
  const key = legKey(entry.fromId!, entry.itemId);
  const origin = trip.items[entry.fromId!];
  const target = trip.items[entry.itemId];
  // Saved with the trip, so the lines and stops are there offline too.
  const route = origin && target ? freshRoute(trip, origin, target) : undefined;
  const transit = route?.transit;
  const distance = origin && target && legDistance(trip, origin, target, lang);
  return (
    <div className="leg">
      <select
        value={mode}
        aria-label={t("board.howThere")}
        onChange={(e) => setLeg(trip.id, key, { mode: e.target.value as TravelMode, auto: false })}
      >
        {[...ROUTABLE_MODES, ...MANUAL_MODES].map((m) => (
          <option key={m} value={m}>
            {t(`mode.${m}`)}
          </option>
        ))}
      </select>{" "}
      {!isRoutable(mode) ? (
        <>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            value={manualMin ?? ""}
            placeholder={entry.legMin != null ? String(Math.round(entry.legMin)) : undefined}
            aria-label={t("board.durationMin")}
            onChange={(e) => setLeg(trip.id, key, { manualMin: e.target.value === "" ? undefined : Number(e.target.value) })}
          />{" "}
          {t("common.min")}
        </>
      ) : entry.legMin != null ? (
        <>
          {entry.legEstimated ? "~" : ""}
          {formatDuration(entry.legMin, lang)}
          {distance && ` · ${distance}`}
        </>
      ) : (
        t("board.addLocations")
      )}
      {entry.leaveBy !== undefined && (
        <>
          {" "}
          <LeaveBy at={entry.leaveBy} />
        </>
      )}
      {entry.exitMin !== undefined && <div>{t("board.exitAirport", { duration: formatDuration(entry.exitMin, lang) })}</div>}
      {transit?.length ? (
        <ol className="transit">
          {transit.map((s, i) => (
            <li key={i}>
              <span
                className="transit-line"
                style={s.color ? { background: s.color, color: s.textColor ?? "#fff" } : undefined}
              >
                {vehicleIcon(s.vehicle)} {s.line}
              </span>{" "}
              {s.departs && <strong>{s.departs} </strong>}
              {s.from} → {s.to}
              {s.stops ? ` · ${t("transit.stops", { n: s.stops })}` : ""}
            </li>
          ))}
          {route?.sampledOn && <li>{t("phoneDay.typicalWeek")}</li>}
        </ol>
      ) : null}
    </div>
  );
}

/** One line under the title: what kind of card it is, in its own terms. */
function subtitle(trip: Trip, item: Item, dayIndex: number, t: T, lang: Lang): string | undefined {
  switch (item.type) {
    case "transport": {
      const tr = item.transport;
      const route = titleSaysRoute(item) ? "" : [tr?.from, tr?.to].filter(Boolean).join(" → ");
      return [route, tr?.number].filter(Boolean).join(" · ") || undefined;
    }
    case "stay": {
      const s = item.stay;
      const nights = Math.max(1, s?.nights ?? 1);
      return [t("board.nights", { n: nights }), s?.checkIn && t("phoneDay.checkIn", { time: s.checkIn })]
        .filter(Boolean)
        .join(" · ");
    }
    case "rental":
      return rentalSummary(trip, item, dayIndex, lang);
    case "dive": {
      const d = item.dive;
      if (!d) return undefined;
      return [
        t("board.dives", { n: d.dives }),
        d.site,
        d.maxDepthM != null && t("phoneDay.maxDepth", { m: d.maxDepthM }),
        diveGas(d) !== "air" && diveGas(d),
        d.center,
        d.prep && t(prepChanges(trip, item).length ? "divePrep.outdated" : prepLabel(d.prep)),
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "activity":
      // An organised tour's location is where it picks you up, not what you see.
      return item.tour?.stops.length && item.location?.address
        ? t("phoneDay.pickUp", { place: item.location.address })
        : item.location?.address;
    default:
      return item.location?.address;
  }
}

interface CardProps extends PlanActions {
  handle: DragHandle;
  trip: Trip;
  item: Item;
  dayIndex: number;
  /** Not for a card in Ideas. */
  timelines?: DayTimeline[];
  entry?: TimelineEntry;
  issues: Issue[];
  highlighted: boolean;
  next?: boolean;
  onSelect: (itemId: string) => void;
  lang: Lang;
}

function ItemCard({ handle, trip, item, dayIndex, timelines, entry, issues, highlighted, next, onSelect, onMenu, lang }: CardProps) {
  const t = useT();
  const attach = useAttach();
  const attached = attach?.count(item.id) ?? 0;
  const [open, setOpen] = useState(false);
  const sub = subtitle(trip, item, dayIndex, t, lang);
  // Head for the card the way the plan travels there.
  const mode = entry?.fromId ? getLeg(trip, entry.fromId, entry.itemId).mode : defaultModeTo(trip, item.id);
  const nav = navigationUrl(item, mode);
  const pin = placeUrl(item);
  const holder = bookingHolder(trip, item);
  const b = withSharedBooking(trip, item).booking;
  // Only a booking has a voucher to show; the card's menu adds one to any other card.
  const voucher = attach && ((dayIndex >= 0 && b) || attached > 0) ? attach : undefined;
  const links = [
    b?.url && { href: b.url, label: t("phoneDay.booking") },
    item.place?.websiteUri && { href: item.place.websiteUri, label: t("phoneDay.website") },
  ].filter(Boolean) as { href: string; label: string }[];
  const prep = item.dive?.prep;
  // DiveDeck runs on the computer: a link to localhost opens nothing on the phone.
  const prepUrl = prep && divePrepUrl(prep, { remote: true });
  if (prepUrl) links.push({ href: prepUrl, label: "DiveDeck" });
  const updateDay = useStore((s) => s.updateDay);
  const moveItem = useStore((s) => s.moveItem);
  const applyFix = (fix: IssueFix) =>
    undoable(trip.id, fix.label, () => {
      if (fix.dayStart) updateDay(trip.id, fix.dayStart.dayId, { startTime: fix.dayStart.time });
      if (fix.moveTo) moveItem(trip.id, item.id, fix.moveTo.dayId);
    });
  const who = participantsOf(trip, item);
  const outdated = prep ? prepChanges(trip, item) : [];
  const dives = !!timelines && hasDiveLog(trip, timelines, item);
  const details = Boolean(item.notes || item.tips || links.length || item.aiReason || prep || dives);

  return (
    <article id={`card-${item.id}`} className={`card type-${item.type}${highlighted ? " highlight" : ""}${next ? " next" : ""}`}>
      {/* Held, a card can be dragged to another place in the day. */}
      <div className="card-row" {...handle}>
        <button
          className="card-main"
          // Tapping a card also shows it on the map; only cards with details fold open.
          onClick={() => {
            onSelect(item.id);
            if (details) setOpen(!open);
          }}
          aria-expanded={details ? open : undefined}
        >
          {entry && (
            <div className="time">
              <span className={entry.fixed ? "fixed" : undefined}>
                {entry.fixed ? <Icon name="lock" size={11} /> : "~"}
                {formatHm(entry.start)}
                {entry.fixed && item.startUnsure && "?"}
              </span>
              <span className="muted">
                {!entry.fixed && !entry.openEnd && "~"}
                {endText(entry)}
              </span>
            </div>
          )}
          <div className="card-body">
            {next && (
              <div className="next-label">
                {t("phoneDay.next")} · {t(`cardKind.${item.type}`)}
              </div>
            )}
            <div className="card-title">
              <span aria-hidden>{itemIcon(item)}</span> {item.title} {who && <Avatars trip={trip} who={who} />}
            </div>
            {meetingText(item) && (
              <div className="meet small">
                <Icon name="people" size={13} /> {t("meeting.title")} {meetingText(item)}
              </div>
            )}
            {sub && <div className="muted small">{sub}</div>}
            {item.type === "rental" && item.rental?.returnPlace && (
              <div className="muted small">{t("phoneDay.returnAt", { place: item.rental.returnPlace })}</div>
            )}
            {item.tour?.stops.length ? (
              <div className="small"><Icon name="map" size={13} /> {item.tour.stops.map((s) => s.name).join(" → ")}</div>
            ) : null}
            {holder && <div className="muted small"><Icon name="link" size={13} /> {t("sharedBooking.partOf", { title: holder.title })}</div>}
            {b && (b.provider || b.reference || b.price || b.status || b.onSite) && (
              <div className="booking small">
                {b.status && <StatusChip status={b.status} />}{" "}
                {[
                  b.provider,
                  b.reference && `#${b.reference}`,
                  b.price && (b.paid ? t("phoneDay.paid", { price: priceText(b.price, lang) }) : priceText(b.price, lang)),
                  b.onSite && t(b.cash ? "phoneDay.onSiteCash" : "phoneDay.onSite", { amount: priceText(b.onSite, lang) }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            )}
          </div>
          {details && <span className="chevron" aria-hidden>{open ? "▴" : "▾"}</span>}
        </button>
        {/* The place on the map and the way there, both always in view as on the web; the menu under them. */}
        <div className="card-side">
          <div className="card-go">
            {pin && (
              <a className="nav-btn pin-btn" href={pin} target="_blank" rel="noreferrer" aria-label={t("phoneDay.showOnMap", { title: item.title })}>
                <Icon name="pin" size={20} />
              </a>
            )}
            {/* The next card has a big Navigate button below. */}
            {nav && !next && (
              <a className="nav-btn" href={nav} target="_blank" rel="noreferrer" aria-label={t("phoneDay.navigate", { title: item.title })}>
                <Icon name="navigate" size={20} />
              </a>
            )}
          </div>
          <button className="tool-icon" aria-label={t("phone.cardMenu", { title: item.title })} onClick={() => onMenu(item.id)}>
            <Icon name="more" size={18} />
          </button>
        </div>
      </div>

      {next && (nav || voucher) && (
        <div className="next-actions">
          {nav && (
            <a className="btn primary" href={nav} target="_blank" rel="noreferrer" aria-label={t("phoneDay.navigate", { title: item.title })}>
              <Icon name="navigate" size={18} />
              {t("phoneDay.navigateShort")}
            </a>
          )}
          {voucher && (
            <button className="btn" onClick={() => voucher.open(item.id)} aria-label={t("attachments.button", { title: item.title, n: attached })}>
              <Icon name="ticket" size={18} />
              {t(attached ? "phoneDay.voucher" : "phoneDay.addVoucher")}
              {attached > 0 && ` · ${attached}`}
            </button>
          )}
        </div>
      )}

      {/* Everything else about the card is in its menu. */}
      {!next && voucher && (
        <div className="card-tools">
          <button
            className={`tool-chip${attached ? " has" : ""}`}
            aria-label={t("attachments.button", { title: item.title, n: attached })}
            onClick={() => voucher.open(item.id)}
          >
            <Icon name="ticket" size={15} />
            {t(attached ? "phoneDay.voucher" : "phoneDay.addVoucher")}
            {attached > 0 && ` · ${attached}`}
          </button>
        </div>
      )}

      {issues.map((issue, i) => (
        <div key={i} className={`issue ${issue.level}`}>
          <Icon name={issue.level === "warn" ? "warn" : "info"} size={14} />
          <span>
            {issue.message}
            {issue.fix && (
              <>
                {" "}
                <button className="issue-fix" onClick={() => applyFix(issue.fix!)}>
                  {issue.fix.label}
                </button>
              </>
            )}
          </span>
        </div>
      ))}

      {open && (
        <div className="card-details">
          {item.aiReason && <p className="muted"><Icon name="bulb" size={13} /> {item.aiReason}</p>}
          {prep && (
            <div className={`prep prep-${prep.status}`}>
              <p>
                <Icon name={prep.status === "ready" ? "check" : "warn"} size={14} /> <b>{t(prepLabel(prep))}{prep.summary && ":"}</b> {prep.summary}
              </p>
              <PrepFirstNote prep={prep} />
              <PrepOutdated changes={outdated} />
              {prep.details && <p className="notes small">{prep.details}</p>}
            </div>
          )}
          {dives && <DiveLog trip={trip} timelines={timelines!} item={item} />}
          {item.notes && <p className="notes">{item.notes}</p>}
          {item.tips && (
            <div className="tips">
              <p>{item.tips.summary}</p>
              <p className="small">
                <b>{t("phoneDay.bestTime")}</b> {item.tips.bestTime}
              </p>
              {item.tips.tickets && (
                <p className="small">
                  <b>{t("phoneDay.tickets")}</b> {item.tips.tickets}
                </p>
              )}
              {item.tips.parking && (
                <p className="small">
                  <b>{t("phoneDay.parking")}</b> {item.tips.parking}
                </p>
              )}
              {item.tips.tips.length > 0 && (
                <ul className="small">
                  {item.tips.tips.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {links.length > 0 && (
            <div className="links">
              {links.map((l) => (
                <a key={l.label} className="btn small" href={l.href} target="_blank" rel="noreferrer">
                  {l.label} ↗
                </a>
              ))}
            </div>
          )}
        </div>
      )}

    </article>
  );
}
