import { COUNTRY_CODES, countryName, countryOf } from "./entry";
import { LANGS, LOCALE, translator, type Lang } from "./i18n";
import { tripDates } from "./itinerary";
import { escapeHtml } from "./shareHtml";
import { travellersOf } from "./split";
import { nightsOf } from "./stays";
import type { EmergencyContact, EmergencyCountry, EmergencyKind, EmergencyNumber, Insurance, Item, Trip } from "./types";

/**
 * The emergency card: whom to call and where to be taken, kept with the trip so the phone has it without
 * internet. Everything here works from TripDeck's own plan; dives only add a hotline and a chamber.
 */

/** The insurance of a trip without named travellers. */
export const SOLO = "me";

/** Where 112 reaches every emergency service by law: the EU and the EEA. Other countries are looked up. */
const DIAL_112 = new Set("AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SI SK".split(" "));

/** Where a driver may not read an address in Latin letters. */
const OWN_SCRIPT = new Set(
  "AE AF AM BD BG BH BT BY CN CY DZ EG ER ET GE GR HK IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK LY MA MK MM MN MO MR MV NP OM PK PS QA RS RU SA SD SY TH TJ TN TW UA YE".split(" "),
);

/** Names on maps that are not the ones Intl gives. */
const ALIASES: Record<string, string> = { usa: "US", uk: "GB", turkey: "TR", "czech republic": "CZ", "korea południowa": "KR", "viet nam": "VN" };
let codes: Map<string, string> | undefined;

/** The country's code from its name in an address, in any language the app speaks. */
export function countryCode(name: string | undefined): string | undefined {
  if (!name) return undefined;
  codes ??= new Map([
    ...LANGS.flatMap((lang) => COUNTRY_CODES.map((code) => [countryName(code, lang).toLowerCase(), code] as const)),
    ...Object.entries(ALIASES),
  ]);
  return codes.get(name.trim().toLowerCase());
}

/** The country a card is in, by its address. */
export const itemCountry = (item: Item | undefined): string | undefined => countryCode(countryOf(item?.location?.address));

/** The countries the trip stays in, in route order: not the airports on the way, nor where only planes are changed. */
export function emergencyCountries(trip: Trip): string[] {
  const found = new Set<string>();
  for (const id of trip.days.flatMap((d) => d.itemIds)) {
    const item = trip.items[id];
    const code = item?.type === "transport" ? undefined : itemCountry(item);
    if (code) found.add(code);
  }
  for (const c of trip.entry?.countries ?? []) if (!c.transit) found.add(c.code);
  if (!found.size) {
    const code = countryCode(trip.destination.split(",").pop());
    if (code) found.add(code);
  }
  for (const code of Object.keys(trip.emergency?.countries ?? {})) found.add(code);
  return [...found];
}

/** The country of a day: where you sleep that night, else where its cards are. */
export function countryOnDay(trip: Trip, dayIndex: number): string | undefined {
  const night = nightsOf(trip)[dayIndex];
  const cards = trip.days[dayIndex]?.itemIds.map((id) => trip.items[id]).filter((i) => i && i.type !== "transport") ?? [];
  return (night?.kind === "stay" ? itemCountry(night.stay) : undefined) ?? cards.map(itemCountry).find(Boolean);
}

/** The country's numbers, the one to call first in front; 112 in the EU when nothing else was saved. */
export function numbersOf(trip: Trip, code: string): EmergencyNumber[] {
  const saved = trip.emergency?.countries?.[code]?.numbers ?? [];
  const order: EmergencyKind[] = ["ambulance", "general", "tourist_police", "police", "fire", "sea_rescue"];
  if (saved.length) return [...saved].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return DIAL_112.has(code) ? [{ kind: "general", phone: "112" }] : [];
}

/** The trip's stays, each once, in route order. */
export function staysOf(trip: Trip): Item[] {
  return trip.days.flatMap((d) => d.itemIds.map((id) => trip.items[id])).filter((i): i is Item => i?.type === "stay");
}

/** The stay to be taken to: tonight's, else (before the trip, or on a night on the way) the next one. */
export function stayFor(trip: Trip, today: number | undefined): { stay: Item; tonight: boolean } | undefined {
  const nights = nightsOf(trip);
  for (let i = today ?? 0; i < nights.length; i++) {
    const night = nights[i];
    if (night.kind === "stay") return { stay: night.stay, tonight: i === today };
  }
  return undefined;
}

/** What a driver needs to see: the name and address as written there, where that differs from the card's. */
export function driverAddress(stay: Item): { name: string; address?: string } | undefined {
  const address = stay.stay?.localAddress ?? stay.location?.address;
  return address || stay.stay?.localName ? { name: stay.stay?.localName ?? stay.title, address } : undefined;
}

/** Whether a stay can be called and shown to a driver. */
export function stayReady(stay: Item): boolean {
  const code = itemCountry(stay);
  return !!stay.stay?.phone && !!(stay.stay.localAddress || (stay.location?.address && !(code && OWN_SCRIPT.has(code))));
}

export const hasDives = (trip: Trip): boolean => trip.days.some((d) => d.itemIds.some((id) => trip.items[id]?.type === "dive"));

/** Everybody to insure: the travellers, or the one person of a trip that names nobody. */
export function insured(trip: Trip): { id: string; name?: string; insurance?: Insurance }[] {
  const people = travellersOf(trip);
  const all = people.length ? people.map((p) => ({ id: p.id, name: p.name })) : [{ id: SOLO }];
  return all.map((p) => ({ ...p, insurance: trip.emergency?.insurance?.[p.id] }));
}

export type EmergencyPart =
  | { kind: "numbers"; code: string; missing: boolean }
  | { kind: "embassy"; code: string; missing: boolean }
  | { kind: "stays"; ready: number; total: number; missing: boolean }
  | { kind: "insurance"; missing: boolean }
  | { kind: "hotline"; missing: boolean }
  | { kind: "chamber"; missing: boolean };

/** Everything the card holds for this trip, and what is still missing. */
export function emergencyParts(trip: Trip): EmergencyPart[] {
  const stays = staysOf(trip);
  const ready = stays.filter(stayReady).length;
  const e = trip.emergency;
  return [
    ...emergencyCountries(trip).flatMap((code): EmergencyPart[] => [
      { kind: "numbers", code, missing: !numbersOf(trip, code).length },
      // At home there is no embassy to go to.
      ...(trip.passports?.includes(code) ? [] : [{ kind: "embassy" as const, code, missing: !e?.countries?.[code]?.embassies?.length }]),
    ]),
    ...(stays.length ? [{ kind: "stays" as const, ready, total: stays.length, missing: ready < stays.length }] : []),
    { kind: "insurance", missing: insured(trip).some((p) => !p.insurance?.policy) },
    ...(hasDives(trip)
      ? [
          { kind: "hotline" as const, missing: !e?.diving?.hotline },
          { kind: "chamber" as const, missing: !e?.diving?.chamber },
        ]
      : []),
  ];
}

export const emergencyMissing = (trip: Trip): number => emergencyParts(trip).filter((p) => p.missing).length;

/** A phone number people can dial: digits, spaces and the usual signs, at most one leading "+". */
export const PHONE_NUMBER = /^\+?[\d*#][\d\s().*#/-]{1,30}$/;

/** A link that dials; undefined for anything but a phone number (it may come from a file or from Claude). */
export function telHref(phone: string | undefined): string | undefined {
  const text = phone?.trim();
  if (!text || !PHONE_NUMBER.test(text)) return undefined;
  // "191 / 1155" is two numbers: the first one.
  return `tel:${text.split("/")[0].replace(/[^\d+*#]/g, "").replace(/#/g, "%23")}`;
}

/** Whether the country's numbers were researched, rather than typed in. */
export const isChecked = (c: EmergencyCountry | undefined): boolean => !!c?.sources.length && c.numbers.length > 0;

/** The card on one sheet of paper; without what only the phone knows (medicines, allergies, relatives). */
export function emergencyHtml(trip: Trip, lang: Lang): string {
  const t = translator(lang);
  const e = escapeHtml;
  const row = (label: string, ...rest: (string | undefined)[]) =>
    `<tr><th>${e(label)}</th><td>${rest.filter(Boolean).map((r) => e(r!)).join("<br>")}</td></tr>`;
  const contact = (c: EmergencyContact) => row(c.name, c.phone, c.address, c.note);
  const section = (title: string, rows: string[]) => (rows.length ? `<h2>${e(title)}</h2><table>${rows.join("")}</table>` : "");
  const countries = emergencyCountries(trip).map((code) => {
    const c = trip.emergency?.countries?.[code];
    const numbers = numbersOf(trip, code).map((n) => row(t(`emergency.kinds.${n.kind}`), n.phone, n.note));
    const checked = c && isChecked(c) ? `<p>${e(t("emergency.checkedOn", { date: new Date(c.checkedAt).toLocaleDateString(LOCALE[lang], { day: "numeric", month: "short", year: "numeric" }) }))}</p>` : "";
    return section(countryName(code, lang), [...numbers, ...(c?.embassies ?? []).map(contact)]) + (numbers.length ? checked : "");
  });
  const stays = staysOf(trip).map((s) => row(s.title, s.stay?.phone, s.stay?.localName, s.stay?.localAddress ?? s.location?.address));
  const policies = insured(trip).flatMap((p) =>
    p.insurance ? [row(p.name ?? t("emergency.insurance"), [p.insurance.insurer, p.insurance.policy].filter(Boolean).join(" · "), p.insurance.phone)] : [],
  );
  const { hotline, chamber } = trip.emergency?.diving ?? {};
  const diving = hasDives(trip) ? [hotline, chamber].flatMap((c) => (c ? [contact(c)] : [])) : [];
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${e(t("emergency.title"))} · ${e(trip.name)}</title><style>
body{font:14px/1.4 system-ui,sans-serif;color:#000;margin:24px}h1{font-size:20px;margin:0}h2{font-size:15px;margin:16px 0 4px}
table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:5px 8px 5px 0;border-top:1px solid #ccc}th{width:40%}p{margin:4px 0;color:#444;font-size:12px}tr{break-inside:avoid}
</style></head><body><h1>${e(t("emergency.title"))}</h1><p>${e([trip.name, tripDates(trip, lang)].filter(Boolean).join(" · "))}</p>
${countries.join("")}${section(t("emergency.stays"), stays)}${section(t("emergency.insurance"), policies)}${section(t("emergency.diving"), diving)}</body></html>`;
}

/** How to fill in the card – for Claude, who searches the web itself and saves the result through MCP. */
export const EMERGENCY_RESEARCH_GUIDE = `Emergency numbers must be right: never write them from memory. Search the web and open the official pages (the country's ministry of health, police or tourism authority, the passport country's foreign ministry and its embassy page; for diving DAN and the chamber's or hospital's own page). Save only numbers you read there, with those pages as sources; leave out what you could not confirm and tell the user.
Per country the trip stays in: ambulance, police, tourist police where there is one, or one general number · the embassy or consulate of the travellers' passports nearest to the route, with its emergency (out of hours) phone · driver: "Please take me to this address" in the local language and script, polite, and its meaning in the user's language.
Stays (update_item stay_phone, stay_local_name, stay_local_address): the hotel's own phone, and its name and address as written locally.
Dives planned: the diver's emergency hotline and the nearest decompression chamber to the dive sites, with a note to confirm it with the dive centre.
Insurance: only what the user or their documents say.
Medicines, allergies, illnesses and relatives' contacts are typed in on the phone only and never leave it: do not ask for them and never save them here, in notes or anywhere else.`;
