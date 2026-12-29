import { sortedLog } from "./diveLog";
import { formatDecimal } from "./time";
import { translator, type Lang } from "./i18n";
import { tripDates, tripDayTitle } from "./itinerary";
import { escapeHtml } from "./shareHtml";
import { itemIcon, type Item, type Trip } from "./types";

/** Where a day's journal photos are kept: with the vouchers, under this instead of a card's id. */
export const journalPhotosOf = (dayId: string) => `day:${dayId}`;

/** The trip with a day's note changed; an empty one is removed. */
export function withJournalNote(trip: Trip, dayId: string, note: string): Trip["journal"] {
  const { [dayId]: _old, ...rest } = trip.journal ?? {};
  return note.trim() ? { ...rest, [dayId]: { note } } : rest;
}

/** How many days have a note or photos, and the first one still without (else the last day). */
export function journalDays(trip: Trip, hasPhotos: (dayId: string) => boolean): { written: number; next: number } {
  const empty = trip.days.map((d) => !trip.journal?.[d.id]?.note && !hasPhotos(d.id));
  const next = empty.indexOf(true);
  return { written: empty.filter((e) => !e).length, next: next < 0 ? Math.max(0, trip.days.length - 1) : next };
}

/** From when a day is worth writing about. */
const EVENING_HOUR = 18;

/** Whether to ask how today was: in the evening, while the day has neither a note nor a photo. */
export function askAboutDay(trip: Trip, dayId: string, now: Date, hasPhotos: boolean): boolean {
  return now.getHours() >= EVENING_HOUR && !hasPhotos && !trip.journal?.[dayId]?.note;
}

/** What the day held, without where one slept and drove. */
function highlights(trip: Trip, itemIds: string[]): Item[] {
  return itemIds.map((id) => trip.items[id]).filter((i) => i && i.type !== "stay" && i.type !== "rental");
}

/** "28.4 m · 47 min, 18 m · 52 min": a card's dives as they went, for its line in the journal. */
export function divesLine(item: Item, lang: Lang): string {
  const t = translator(lang);
  return sortedLog(item.dive?.log)
    .map((d) => t("diveLog.line", { depth: formatDecimal(d.maxDepthM, lang), min: Math.round(d.durationMin) }))
    .join(", ");
}

const STYLE = `
:root{color-scheme:light}*{box-sizing:border-box}
body{margin:0;background:#fffaf5;color:#1f2937;font:17px/1.6 Georgia,"Times New Roman",serif}
main{max-width:820px;margin:0 auto;padding:0 20px 48px}
header{padding:48px 0 20px;text-align:center;border-bottom:3px solid;border-image:linear-gradient(90deg,#fb923c,#f43f5e 60%,#be185d) 1}
h1{margin:0;font-size:2.2rem;line-height:1.2}h2{margin:0 0 4px;font-size:1.3rem;color:#9a3412}
.m{color:#64748b;font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
section{margin:36px 0}.note{white-space:pre-line;margin:10px 0 0}
.photos{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;margin-top:14px}
img{display:block;width:100%;max-height:560px;object-fit:cover;border-radius:10px}
.photos:has(img:only-child) img{object-fit:contain;background:#f1f5f9}
@media print{body{background:#fff;font-size:12pt}section{margin:18pt 0}h2{break-after:avoid}img{max-height:9cm;break-inside:avoid}}
`;

/**
 * The journal as one self-contained web page to send or print: the days with a note or photos, and what
 * each held. `photos`: data URLs by day id. No bookings, prices or addresses – it is made to be shown.
 */
export function journalHtml(trip: Trip, photos: Map<string, string[]>, lang: Lang = "en"): string {
  const t = translator(lang);
  const e = escapeHtml;
  const days = trip.days.flatMap((day, i) => {
    const note = trip.journal?.[day.id]?.note.trim();
    const pictures = photos.get(day.id) ?? [];
    if (!note && !pictures.length) return [];
    const held = highlights(trip, day.itemIds).map((item) => `${itemIcon(item)} ${e([item.title, divesLine(item, lang)].filter(Boolean).join(" – "))}`);
    return [
      [
        `<section><h2>${e(tripDayTitle(trip, i, lang))}</h2>`,
        held.length ? `<div class="m">${held.join(" · ")}</div>` : "",
        note ? `<p class="note">${e(note)}</p>` : "",
        pictures.length ? `<div class="photos">${pictures.map((src) => `<img src="${e(src)}" alt="">`).join("")}</div>` : "",
        "</section>",
      ].join(""),
    ];
  });
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${e(trip.name)} – ${e(t("journal.title"))}</title>
<style>${STYLE}</style>
</head>
<body><main>
<header><h1>${e(trip.name)}</h1><div class="m">${e([trip.destination, tripDates(trip, lang)].filter(Boolean).join(" · "))}</div></header>
${days.join("\n")}
</main></body>
</html>
`;
}
