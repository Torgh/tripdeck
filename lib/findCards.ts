import type { Item, Trip } from "./types";

/** Without case and accents, so "koscioł" finds "Kościół". */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ł/g, "l");

/** What a card can be found by, its title aside. */
function details(item: Item): string {
  const { booking: b, transport: tr } = item;
  return [
    item.location?.address,
    item.notes,
    b?.provider,
    b?.reference,
    tr?.from,
    tr?.to,
    tr?.number,
    item.meeting?.place,
    ...(item.tour?.stops ?? []).map((s) => s.name),
  ]
    .filter(Boolean)
    .join(" \n ");
}

export interface FoundCard {
  item: Item;
  /** -1 in Ideas. */
  dayIndex: number;
}

/** The trip's cards that have every word of `query`, those with it in the title first, in the order of the trip. */
export function findCards(trip: Trip, query: string): FoundCard[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const cards = [...trip.days.map((d) => d.itemIds), trip.ideas].flatMap((ids, i) =>
    ids.flatMap((id) => (trip.items[id] ? [{ item: trip.items[id], dayIndex: i < trip.days.length ? i : -1 }] : [])),
  );
  const has = (text: string) => words.every((w) => text.includes(w));
  const inTitle = cards.filter(({ item }) => has(plain(item.title)));
  const elsewhere = cards.filter((c) => !inTitle.includes(c) && has(plain(`${c.item.title} ${details(c.item)}`)));
  return [...inTitle, ...elsewhere];
}
