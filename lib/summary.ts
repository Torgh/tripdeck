import { countryOf } from "./entry";
import { haversineM } from "./geo";
import { waysOf } from "./participants";
import { freshRoute, getLeg, type DayTimeline } from "./timeline";
import { headsFor, isRoutable, leavesFrom, type Item, type TransportKind, type TravelMode, type Trip } from "./types";

/** Roads wind: a straight line times this is a fair guess of the distance driven. */
const ROAD_FACTOR = 1.3;

type Way = "flown" | "sea" | "rail" | "road" | "transit" | "walk" | "bike";

/** How each way of travel is shown, in this order. */
export const WAY_ICON: Record<Way, string> = { flown: "✈️", road: "🚗", transit: "🚌", rail: "🚆", sea: "⛴️", bike: "🚲", walk: "🚶" };

const LEG_WAY: Record<TravelMode, Way> = {
  DRIVE: "road",
  TWO_WHEELER: "road",
  TRANSIT: "transit",
  WALK: "walk",
  BICYCLE: "bike",
  FERRY: "sea",
  BOAT: "sea",
  FLIGHT: "flown",
};

export interface TripSummary {
  days: number;
  /** Nights booked in stays. */
  nights: number;
  stays: number;
  /** Places, meals and activities on the days. */
  places: number;
  dives: number;
  diveDays: number;
  /** The dives as logged; none until one is. */
  logged?: { dives: number; minutes: number; deepestM: number; life: string[] };
  flights: number;
  ferries: number;
  trains: number;
  /** Kilometres by way of travel (`road` by car or scooter); `estimated` when some legs have no route yet. */
  km: Record<Way, number>;
  estimated: boolean;
  /** Countries the cards are in (from the entry check, else from addresses), in trip order. */
  countries: string[];
  highest?: { m: number; title: string };
}

const TRANSPORT_WAY: Partial<Record<TransportKind, Way>> = {
  flight: "flown",
  ferry: "sea",
  boat: "sea",
  train: "rail",
  bus: "transit",
  car_rental: "road",
};

/** The trip in numbers: days, nights, places, dives, how far it went and where. */
export function tripSummary(trip: Trip, timelines: DayTimeline[]): TripSummary {
  const out: TripSummary = {
    days: trip.days.length,
    nights: 0,
    stays: 0,
    places: 0,
    dives: 0,
    diveDays: 0,
    flights: 0,
    ferries: 0,
    trains: 0,
    km: { flown: 0, sea: 0, rail: 0, road: 0, transit: 0, walk: 0, bike: 0 },
    estimated: false,
    countries: [],
  };
  const countries = new Set<string>();
  const cards = trip.days.flatMap((d) => d.itemIds.map((id) => trip.items[id]).filter((i): i is Item => !!i));

  for (const day of trip.days) {
    if (day.itemIds.some((id) => trip.items[id]?.type === "dive")) out.diveDays++;
  }
  const log = cards.flatMap((i) => i.dive?.log ?? []);
  if (log.length) {
    out.logged = {
      dives: log.length,
      minutes: log.reduce((n, d) => n + d.durationMin, 0),
      deepestM: Math.max(...log.map((d) => d.maxDepthM)),
      life: [...new Set(log.flatMap((d) => d.life ?? []))],
    };
  }
  for (const item of cards) {
    if (item.type === "stay") {
      out.stays++;
      out.nights += Math.max(1, item.stay?.nights ?? 1);
    }
    if (item.type === "place" || item.type === "food" || item.type === "activity") out.places++;
    if (item.type === "dive") out.dives += item.dive?.dives ?? 1;
    if (item.type === "transport" && item.transport) {
      const kind = item.transport.kind;
      if (kind === "flight") out.flights++;
      if (kind === "ferry" || kind === "boat") out.ferries++;
      if (kind === "train") out.trains++;
      const way = TRANSPORT_WAY[kind];
      if (way && item.location && item.transport.toLocation) {
        out.km[way] += haversineM(item.location, item.transport.toLocation) / 1000;
      }
    }
    const elevation = item.location?.elevationM;
    if (elevation != null && (!out.highest || elevation > out.highest.m)) out.highest = { m: Math.round(elevation), title: item.title };
    if (item.type !== "transport") {
      const country = countryOf(item.location?.address);
      if (country) countries.add(country);
    }
  }

  // Travel between the cards: the route when there is one, else a guess from the straight line.
  for (const tl of timelines) {
    for (const e of waysOf(tl)) {
      const from = e.fromId ? trip.items[e.fromId] : undefined;
      const to = trip.items[e.itemId];
      const origin = from && leavesFrom(from);
      const target = to && headsFor(to);
      if (!from || !target || !origin) continue;
      const mode = getLeg(trip, from.id, to.id).mode;
      const straightKm = haversineM(origin, target) / 1000;
      const way = LEG_WAY[mode];
      if (!isRoutable(mode)) out.km[way] += straightKm;
      else {
        const route = freshRoute(trip, from, to);
        if (route) out.km[way] += route.distanceM / 1000;
        else if (straightKm > 0.05) {
          out.km[way] += straightKm * ROAD_FACTOR;
          out.estimated = true;
        }
      }
    }
  }
  for (const way of Object.keys(out.km) as Way[]) out.km[way] = Math.round(out.km[way]);

  const checked = trip.entry?.countries.filter((c) => !c.transit).map((c) => c.name);
  out.countries = checked?.length ? checked : [...countries];
  return out;
}
