import { computeClockNotes, mergeIssues } from "./clock";
import { computeDiveWarnings } from "./diveSafety";
import { translator, type Lang } from "./i18n";
import { tripDates, tripDayTitle } from "./itinerary";
import { participantsOf, waysOf, whoText } from "./participants";
import { itemSubtitle } from "./shareHtml";
import { nightsOf } from "./stays";
import { formatDuration, formatHm } from "./time";
import { endText, getLeg, type DayTimeline } from "./timeline";
import { itemIcon, meetingText, type Item, type Trip } from "./types";
import { withSharedBooking } from "./sharedBooking";

/** What of the plan goes into a chat with an assistant that cannot open TripDeck itself. */
export interface PlanTextOptions {
  lang?: Lang;
  /** What to ask; a general "what would you improve?" when empty. */
  question?: string;
  /** Only this day (from 0), instead of the whole trip with its ideas. */
  day?: number;
  notes: boolean;
  prices: boolean;
  /** Booking providers and numbers: rarely needed for advice, so left out unless asked for. */
  references: boolean;
}

/** The plan as plain text with a question on top, to share with the Claude app or paste into a chat. */
export function tripPlanText(trip: Trip, timelines: DayTimeline[], options: PlanTextOptions): string {
  const { lang = "en", day: only } = options;
  const t = translator(lang);
  const warnings = mergeIssues(computeDiveWarnings(trip, timelines, lang), computeClockNotes(trip, timelines, lang));
  const nights = nightsOf(trip);

  const details = (item: Item): string[] => {
    const b = withSharedBooking(trip, item).booking;
    const who = whoText(trip, participantsOf(trip, item));
    const about = [
      who && `${t("participants.legend")}: ${who}`,
      itemSubtitle(item),
      meetingText(item) && `${t("meeting.title")}: ${meetingText(item)}`,
      b?.status && t(`bookingStatus.${b.status}`),
      options.references && b?.provider,
      options.references && b?.reference && `#${b.reference}`,
      options.prices && b?.price && `${b.price}${b.paid ? ` ✓ ${t("share.paid")}` : ""}`,
      options.prices && b?.onSite && `${t("ics.onSite")}: ${b.onSite}${b.cash ? ` (${t("ics.cash")})` : ""}`,
    ].filter(Boolean);
    const notes = options.notes ? item.notes?.trim() : undefined;
    return [...(about.length ? [`   ${about.join(" · ")}`] : []), ...(notes ? [`   ${notes.replace(/\n/g, "\n   ")}`] : [])];
  };

  const dayLines = (tl: DayTimeline): string[] => {
    const night = nights[tl.dayIndex];
    const lines = ["", `## ${tripDayTitle(trip, tl.dayIndex, lang)}`];
    if (tl.base) lines.push(`🏨 ${t("ask.wakeUp", { title: tl.base.title })}`);
    if (!tl.entries.length) lines.push(t("share.free"));
    for (const e of tl.entries) {
      const item = trip.items[e.itemId];
      for (const way of waysOf({ entries: [e] })) {
        if (!way.fromId || way.legMin == null || way.legMin < 1) continue;
        const { mode } = getLeg(trip, way.fromId, e.itemId);
        lines.push(`   ↓ ${e.ways ? `${whoText(trip, way.who)}: ` : ""}${t(`mode.${mode}`)} ${way.legEstimated ? "~" : ""}${formatDuration(way.legMin, lang)}`);
      }
      lines.push(`- ${e.fixed ? "" : "~"}${formatHm(e.start)}–${endText(e)} ${itemIcon(item)} ${item.title}`, ...details(item));
      for (const issue of [...e.issues, ...(warnings.get(item.id) ?? [])]) {
        lines.push(`   ${issue.level === "warn" ? "⚠️" : "ℹ️"} ${issue.message}`);
      }
    }
    if (night?.kind === "stay") lines.push(`🌙 ${night.stay.title}`);
    if (night?.kind === "transport") lines.push(`🌙 ${t("share.overnight", { title: night.item.title })}`);
    if (night?.kind === "none") lines.push(`🌙 ${t("ask.noStay")}`);
    return lines;
  };

  const ideas = only === undefined ? trip.ideas.map((id) => trip.items[id]).filter(Boolean) : [];
  return [
    options.question?.trim() || t("ask.defaultQuestion"),
    "",
    t("ask.context"),
    "",
    `# ${trip.name}`,
    [trip.destination, tripDates(trip, lang)].filter(Boolean).join(" · "),
    ...(trip.interests.trim() ? [`${t("ask.interests")}: ${trip.interests.trim()}`] : []),
    ...timelines.filter((tl) => only === undefined || tl.dayIndex === only).flatMap(dayLines),
    ...(ideas.length ? ["", `## 💡 ${t("common.ideas")}`] : []),
    ...ideas.flatMap((item) => [`- ${itemIcon(item)} ${item.title}`, ...details(item)]),
  ].join("\n");
}
