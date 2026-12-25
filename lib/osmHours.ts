import { LOCALE, translator, type Lang } from "./i18n";

const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** OpenStreetMap's opening hours, readable: "Tu-Su 10:00-18:00; PH off" → "wt.–niedz. 10:00–18:00; święta zamknięte". */
export function localHours(hours: string, lang: Lang): string {
  const t = translator(lang);
  // 1 January 2024 was a Monday.
  const name = (month: number, day: number, part: Intl.DateTimeFormatOptions) =>
    new Date(2024, month, day).toLocaleDateString(LOCALE[lang], part);
  const words: Record<string, string> = { off: t("suggest.closed"), closed: t("suggest.closed"), PH: t("suggest.holidays"), easter: t("suggest.easter") };
  DAYS.forEach((d, i) => (words[d] = name(0, i + 1, { weekday: "short" })));
  MONTHS.forEach((m, i) => (words[m] = name(i, 1, { month: "short" })));
  return hours
    .replace(/[A-Za-z]+/g, (word) => words[word] ?? word)
    .replace(/\s*-\s*/g, "–")
    .replace(/([,;])(?=\S)/g, "$1 ");
}
