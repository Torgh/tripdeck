import type { Item, Trip } from "./types";

/**
 * One booking on several cards – a three-day dive package, a pass for two museums. One card holds it
 * (provider, number, price, status); the others point at that card with `booking.partOf` and show its
 * details, so nothing is typed or counted twice.
 */

/** The card that holds this card's booking, when it is part of another card's. */
export function bookingHolder(trip: Pick<Trip, "items">, item: Item | undefined): Item | undefined {
  const id = item?.booking?.partOf;
  const holder = id && id !== item.id ? trip.items[id] : undefined;
  return holder && !holder.booking?.partOf ? holder : undefined;
}

/** The cards that are part of this card's booking, in trip order. */
export function bookingParts(trip: Trip, itemId: string): Item[] {
  return [...trip.days.flatMap((d) => d.itemIds), ...trip.ideas]
    .map((id) => trip.items[id])
    .filter((i) => i && i.id !== itemId && i.booking?.partOf === itemId);
}

/**
 * The card as it is shown: with the shared booking's provider, number, link and status. Its price stays
 * on the card that holds it; what this card is paid on site is its own.
 */
export function withSharedBooking(trip: Pick<Trip, "items">, item: Item): Item {
  const holder = bookingHolder(trip, item);
  if (!holder) return item;
  const { provider, reference, url, status } = holder.booking ?? {};
  return { ...item, booking: { ...item.booking, provider, reference, url, status } };
}

/** Cards whose booking this one can be part of: booked themselves, and not part of another booking. */
export function bookingChoices(trip: Trip, itemId: string): Item[] {
  if (bookingParts(trip, itemId).length) return [];
  return [...trip.days.flatMap((d) => d.itemIds), ...trip.ideas]
    .map((id) => trip.items[id])
    .filter((i) => {
      const b = i?.booking;
      return i && i.id !== itemId && b && !b.partOf && !!(b.provider || b.reference || b.price || b.status);
    });
}

/** Before a card goes: the next card of its booking takes the booking over, and the others follow it. */
export function handOverBooking(trip: Trip, itemId: string): Trip {
  const [next, ...others] = bookingParts(trip, itemId);
  if (!next) return trip;
  const { onSite: _o, cash: _c, ...shared } = trip.items[itemId]?.booking ?? {};
  const { partOf: _p, ...own } = next.booking!;
  const items = { ...trip.items, [next.id]: { ...next, booking: { ...shared, ...own } } };
  for (const o of others) items[o.id] = { ...o, booking: { ...o.booking, partOf: next.id } };
  return { ...trip, items };
}
