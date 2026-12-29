import { translator, type Lang } from "./i18n";
import { navigationUrl, tripDayLabel } from "./itinerary";
import { dayFor, waysOf, whoText } from "./participants";
import { wallTime } from "./reminders";
import { formatHm, isoDate } from "./time";
import { beThereBy, computeTripTimeline, getLeg } from "./timeline";
import { headsFor, itemIcon, type Trip } from "./types";

/**
 * One stop as the phone's home screen widget shows it. All of it is worked out here, for the widget to
 * go from one stop to the next without the app running. No booking numbers or prices: anyone who sees
 * the screen can read it.
 */
export interface WidgetStop {
  tripId: string;
  day: number;
  /** Epoch ms after which the next stop is shown. */
  until: number;
  title: string;
  /** "Wed 23 Dec · 08:00", with "~" when the time only follows from the plan. */
  when: string;
  /** Where to, and when to leave. */
  detail: string;
  /** Google Maps directions. */
  navigate?: string;
}

/** Someone running a little late still sees where they are heading. */
const LATE_MS = 30 * 60_000;
/** Enough for a few days without opening the app. */
const MAX_STOPS = 40;

/** The stops still to come on all dated trips, soonest first; `personOf`: whose day to follow on a trip. */
export function widgetStops(trips: Trip[], lang: Lang = "en", now = new Date(), personOf: (trip: Trip) => string | undefined = () => undefined): WidgetStop[] {
  const t = translator(lang);
  const stops: (WidgetStop & { at: number })[] = [];
  for (const trip of trips) {
    if (!trip.startDate) continue;
    const person = personOf(trip);
    for (const day of computeTripTimeline(trip, lang).map((tl) => dayFor(tl, person))) {
      if (!day.date) continue;
      for (const entry of day.entries) {
        const item = trip.items[entry.itemId];
        if (!item) continue;
        const by = beThereBy(item) !== undefined ? beThereBy(item)! + (entry.shift ?? 0) : entry.start;
        const at = wallTime(isoDate(day.date), by, item.location?.timeZone).getTime();
        if (at + LATE_MS <= now.getTime()) continue;
        // When the group comes from different places: the longest way, so nobody leaves too late.
        const travel = Math.round(Math.max(...waysOf({ entries: [entry] }).map((w) => w.legMin ?? 0)));
        const place = item.meeting?.place ?? headsFor(item)?.address;
        stops.push({
          at,
          tripId: trip.id,
          day: day.dayIndex,
          until: at + LATE_MS,
          title: `${itemIcon(item)} ${item.title}${entry.who && !(person && entry.who.length === 1) ? ` (${whoText(trip, entry.who)})` : ""}`,
          when: `${tripDayLabel(trip, day.dayIndex, lang)} · ${entry.fixed || item.meeting?.time ? "" : "~"}${formatHm(by)}`,
          detail: [travel > 0 && t("reminders.leaveBy", { time: formatHm((entry.due ?? by) - travel) }), place].filter(Boolean).join(" · "),
          navigate: navigationUrl(item, entry.fromId ? getLeg(trip, entry.fromId, item.id)?.mode : undefined),
        });
      }
    }
  }
  return stops
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_STOPS)
    .map(({ at: _at, ...stop }) => stop);
}
