export type ItemType = "place" | "food" | "activity" | "stay" | "rental" | "dive" | "transport";

/** Modes Google's Routes API can compute. */
export const ROUTABLE_MODES = ["DRIVE", "WALK", "BICYCLE", "TRANSIT", "TWO_WHEELER"] as const;
/** Modes where the user enters the duration by hand. */
export const MANUAL_MODES = ["FERRY", "BOAT", "FLIGHT"] as const;

export type RoutableMode = (typeof ROUTABLE_MODES)[number];
export type ManualMode = (typeof MANUAL_MODES)[number];
export type TravelMode = RoutableMode | ManualMode;

export function isRoutable(mode: TravelMode): mode is RoutableMode {
  return (ROUTABLE_MODES as readonly string[]).includes(mode);
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Location extends LatLng {
  address?: string;
  placeId?: string;
  /** Metres above sea level. `null` means the lookup was attempted and failed. */
  elevationM?: number | null;
  /** IANA time zone, e.g. "Asia/Bangkok" – looked up for flights, ferries and trains. `null`: lookup failed. */
  timeZone?: string | null;
}

/** Mirrors Google Places `regularOpeningHours.periods` (day: 0 = Sunday). */
export interface OpeningPoint {
  day: number;
  hour: number;
  minute: number;
}
export interface OpeningPeriod {
  open: OpeningPoint;
  close?: OpeningPoint;
}

export interface PlaceInfo {
  rating?: number;
  userRatingCount?: number;
  primaryType?: string;
  types?: string[];
  openingPeriods?: OpeningPeriod[];
  googleMapsUri?: string;
  websiteUri?: string;
  editorialSummary?: string;
}

export type Gas = "air" | "nitrox" | "trimix";

/** "ready": good to go; "check": something to sort out first (the mix, a refresher, a depth not dived yet). */
export type DivePrepStatus = "ready" | "check";

/**
 * The diver's preparation for a dive, saved by their coach from DiveDeck (through the
 * MCP servers of both apps). TripDeck shows it; the preparation itself lives in DiveDeck.
 */
export interface DivePrep {
  status: DivePrepStatus;
  /** One or two sentences: how ready the diver is and what to sort out. */
  summary: string;
  /** The full preparation in DiveDeck. */
  url?: string;
  /**
   * The preparation itself as plain text (limits, gas plan, what to ask the dive centre), so it can
   * be read without DiveDeck – on the phone during the trip, or printed.
   */
  details?: string;
  updatedAt: string;
  /** DiveDeck's first check, from the dive log alone: no companion has prepared this dive yet. */
  first?: true;
  /** What the card said when it was made: a later change makes it out of date (lib/divePrep.ts). */
  basis?: DivePrepBasis;
}

/** The parts of a dive's plan a preparation is worked out from. */
export interface DivePrepBasis {
  /** Taken from the card here: what is missing was not set, rather than not known. */
  full?: boolean;
  /** "YYYY-MM-DD". */
  date?: string;
  startTime?: string;
  site?: string;
  maxDepthM?: number;
  gas?: string;
  dives?: number;
  /** The next flight's departure, "YYYY-MM-DD HH:MM". */
  flight?: string;
}

/** One dive as it went: typed in, or from the dive log in DiveDeck. */
export interface DiveLogEntry {
  /** The dive's id in DiveDeck; none when typed in here. */
  id?: string;
  /** "HH:MM" it went down. */
  start?: string;
  site?: string;
  maxDepthM: number;
  durationMin: number;
  /** With decompression stops: 24 h before flying. */
  deco?: boolean;
  /** Marine life seen, from DiveDeck. */
  life?: string[];
  /** A few dozen points of the profile: minutes from the start, metres deep. */
  profile?: [number, number][];
}

export interface DiveDetails {
  site?: string;
  /** Where the dive itself is, when not at the card's place (the dive centre, the pier). */
  siteLocation?: Location;
  center?: string;
  /** Number of dives in this outing (e.g. a two-tank boat trip = 2). */
  dives: number;
  maxDepthM?: number;
  gas: Gas;
  /** The mix, once known: "EAN32", "Tx 18/45". `gas` stays its kind. */
  mix?: string;
  prep?: DivePrep;
  /** When the preparation was taken off the card here: DiveDeck brings back only a newer one. */
  prepRemovedAt?: string;
  /** "HH:MM" the last dive really ended: no-fly time counts from it instead of from the plan. */
  endedAt?: string;
  /** The dives as they went. */
  log?: DiveLogEntry[];
}

/** The gas as divers write it: the mix when known, else its kind. */
export function diveGas(dive: Pick<DiveDetails, "gas" | "mix">): string {
  return dive.mix?.trim() || dive.gas;
}

/**
 * The preparation's link, only when it is a web address: it comes from the coach, not from TripDeck.
 * `remote`: for a device other than the computer DiveDeck runs on (the phone), where a link to
 * localhost would open nothing.
 */
export function divePrepUrl(prep: Pick<DivePrep, "url">, { remote = false } = {}): string | undefined {
  if (!prep.url || !/^https?:\/\//i.test(prep.url)) return undefined;
  if (remote && isLocalUrl(prep.url)) return undefined;
  return prep.url;
}

/** A link to this computer only: localhost, 127.x, [::1]. */
export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host.endsWith(".localhost") || /^127\./.test(host) || host === "[::1]";
  } catch {
    return false;
  }
}

export const DIVE_PREP_LABEL: Record<DivePrepStatus, string> = { ready: "Prepared", check: "Check prep" };
export const DIVE_PREP_ICON: Record<DivePrepStatus, string> = { ready: "✅", check: "⚠️" };

export type TransportKind = "flight" | "ferry" | "train" | "bus" | "car_rental" | "boat" | "other";

export interface TransportDetails {
  kind: TransportKind;
  from?: string;
  to?: string;
  number?: string;
  /** Flights: minutes to be at the airport before departure; `AIRPORT_MIN` when not set. */
  airportMin?: number;
  /** Flights: minutes from landing to leaving the airport; `AIRPORT_EXIT_MIN` when not set. */
  exitMin?: number;
  /** What one person may take, kg: in the hold (or on board a boat), and in the cabin. */
  bagKg?: number;
  cabinKg?: number;
  /** Where it arrives (airport, port, station). The card's own location is the departure; travel to the next card starts here. */
  toLocation?: Location;
}

export interface StayDetails {
  nights: number;
  /** Earliest check-in "HH:MM" on the first day. */
  checkIn?: string;
  /** Latest check-out "HH:MM" on the morning after the last night. */
  checkOut?: string;
  /** Reception's number, for the emergency card. */
  phone?: string;
  /** Its name and address in the local language and script, to show to a driver. */
  localName?: string;
  localAddress?: string;
}

export type RentalVehicle = "car" | "scooter" | "motorbike" | "bicycle";

/** A car, scooter, motorbike or bicycle hire. The card sits on the pick-up day; `startTime` is the pick-up time. */
export interface RentalDetails {
  vehicle: RentalVehicle;
  /** Rental length in days: the vehicle goes back on the day `days` after pick-up. */
  days: number;
  /** Return "HH:MM" on the last day. */
  returnTime?: string;
  /** Where it goes back, when not where it was picked up (the card's location). */
  returnPlace?: string;
  returnLocation?: Location;
}

/** A place an organised tour visits. */
export interface TourStop {
  name: string;
  location?: Location;
}

/** An organised tour (type activity). The card's location is where it picks you up or where you meet the guide. */
export interface TourDetails {
  /** Places visited, in order. They show on the map but do not affect travel times. */
  stops: TourStop[];
}

export const RENTAL_VEHICLES: RentalVehicle[] = ["car", "scooter", "motorbike", "bicycle"];

export const RENTAL_VEHICLE_ICON: Record<RentalVehicle, string> = {
  car: "🚗",
  scooter: "🛵",
  motorbike: "🏍️",
  bicycle: "🚲",
};

/** Where a booking stands: done, paid but not confirmed yet, or still to be booked. */
export type BookingStatus = "confirmed" | "pending" | "todo";

export const BOOKING_STATUSES: BookingStatus[] = ["confirmed", "pending", "todo"];

export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  confirmed: "Confirmed",
  pending: "Waiting for confirmation",
  todo: "To book",
};

export const BOOKING_STATUS_ICON: Record<BookingStatus, string> = {
  confirmed: "✅",
  pending: "⏳",
  todo: "📝",
};

export interface Booking {
  /** Part of the booking on this other card (its id), which holds the number, the price and the status. */
  partOf?: string;
  provider?: string;
  reference?: string;
  url?: string;
  /** As written, with its currency: "€189", "1 500 THB". The budget reads the amount from it. */
  price?: string;
  status?: BookingStatus;
  /** Already paid – the budget splits paid from still to pay. */
  paid?: boolean;
  /** The traveller (id) who paid it. */
  paidBy?: string;
  /** Everybody shares the cost, although only some take part (`Item.who`); otherwise those who do. */
  sharedByAll?: boolean;
  /**
   * Still to pay at the place itself, as written with its currency: "600 MXN" (a cenote's entrance,
   * a park fee). Counted in the budget as still to pay, apart from `price`.
   */
  onSite?: string;
  /** The place takes only cash for `onSite`: the budget lists it under cash to bring. */
  cash?: boolean;
  /**
   * YYYY-MM-DD: the last day to book or confirm it (seats sell out, an operator's deadline). While
   * it is still to book or waiting, To sort out lists it by this date, together with the entry deadlines.
   */
  bookBy?: string;
  /**
   * The operator gives no booking number – the confirmation (a WhatsApp message, an e-mail) has none.
   * Set only by the traveller or with their consent; To sort out then stops asking for the number.
   */
  noReference?: boolean;
}

export interface AiTips {
  summary: string;
  bestTime: string;
  suggestedDurationMin: number;
  tickets?: string;
  parking?: string;
  tips: string[];
  generatedAt: string;
}

/** Where and when to turn up, when it is not the card's own place and time: a dive centre at 7:30, a hotel lobby for a tour. */
export interface Meeting {
  /** "HH:MM", before the card starts. */
  time?: string;
  /** Its name or how to find it: "Dive centre", "in front of the church". */
  place?: string;
  location?: Location;
}

export interface Item {
  id: string;
  type: ItemType;
  title: string;
  location?: Location;
  /** Fixed start time "HH:MM". Without it the planner flows the item after the previous one. */
  startTime?: string;
  /** The start time is only a guess until the operator confirms it. */
  startUnsure?: boolean;
  durationMin?: number;
  notes?: string;
  place?: PlaceInfo;
  dive?: DiveDetails;
  transport?: TransportDetails;
  stay?: StayDetails;
  rental?: RentalDetails;
  tour?: TourDetails;
  meeting?: Meeting;
  booking?: Booking;
  /** The travellers (ids) who take part, when not everybody does; read it with `participantsOf`. */
  who?: string[];
  tips?: AiTips;
  /** Set when the card came from an AI suggestion. */
  aiReason?: string;
}

export interface Day {
  id: string;
  itemIds: string[];
  /** When the day starts, "HH:MM". */
  startTime: string;
  /** Where the day is, e.g. "Hanoi" – set from the trip's outline, or by hand. */
  label?: string;
}

/**
 * One stop of a trip's rough outline: a region or town and how many days to spend there, e.g.
 * "Hanoi, 3 days". Sketched before the days are planned; `applyOutline` lays it over the days.
 */
export interface OutlineStop {
  id: string;
  name: string;
  days: number;
  /** Found from the name, for the map, the climate and the ideas nearby. */
  location?: LatLng;
}

/** One ride on a public-transport route (the walks between rides are only counted in `walkMin`). */
export interface TransitStep {
  /** Google's vehicle type, e.g. SUBWAY, HEAVY_RAIL, BUS, FERRY. */
  vehicle: string;
  line: string;
  /** Line colours as "#rrggbb", when the operator publishes them. */
  color?: string;
  textColor?: string;
  from: string;
  to: string;
  stops?: number;
  /** Local "HH:MM" at the stops. */
  departs?: string;
  arrives?: string;
  headsign?: string;
  polyline?: string;
}

/** When a public-transport route is planned for: leave at, or (arriveBy) be there by, a local date and time. */
export interface RouteTime {
  date: string;
  time: string;
  arriveBy?: boolean;
}

export interface RouteResult {
  /** Cache key: mode + both endpoints. A changed location invalidates the result. */
  key: string;
  durationSec: number;
  distanceM: number;
  polyline?: string;
  /** Public transport: the rides, in order. */
  transit?: TransitStep[];
  /** Public transport: minutes on foot, to, between and from the stops. */
  walkMin?: number;
  /** Public transport: the time it was planned for (`routeTimeKey`); a new time in the plan fetches it again. */
  at?: string;
  /**
   * Public transport: the trip's timetable isn't published yet, so this is the same weekday and time
   * on this date ("YYYY-MM-DD") – a typical week rather than the actual day.
   */
  sampledOn?: string;
}

export interface Leg {
  mode: TravelMode;
  /**
   * The mode follows the default (`defaultModeTo`) rather than being picked for this leg, so it changes
   * when the default does – e.g. a scooter rental moved to another day. Stored only to cache the route.
   * Legs saved before this existed count as following the default when they use the trip's default mode.
   */
  auto?: boolean;
  /** Duration for manual modes (ferry, boat, flight). */
  manualMin?: number;
  result?: RouteResult;
  error?: { key: string; message: string };
}

export interface TripBudget {
  /** ISO 4217 code, one of `RATE_CURRENCIES`. */
  currency?: string;
  limit?: number;
  /** The traveller who paid whatever names nobody. */
  mainPayer?: string;
}

export type EntryKind = "visa" | "passport" | "arrival_form" | "health" | "insurance" | "driving" | "customs" | "other";

/** ok: nothing to do · action: something to apply for or fill in · warn: a rule that can stop you · info: good to know. */
export type EntryLevel = "ok" | "action" | "warn" | "info";

/** One entry rule or formality for a country, e.g. "e-Visa – apply at least 3 days before". */
export interface EntryRequirement {
  kind: EntryKind;
  level: EntryLevel;
  title: string;
  details?: string;
  /** "YYYY-MM-DD": the last day to do it (`level` action). */
  dueBy?: string;
  /** An official page for it; only links the research actually found are kept. */
  url?: string;
  /** Ticked off by the traveller. */
  done?: boolean;
}

export interface EntrySource {
  title: string;
  url: string;
}

export interface EntryCountry {
  /** ISO 3166-1 alpha-2. */
  code: string;
  name: string;
  /** Only changing planes or ships there. */
  transit?: boolean;
  /** "YYYY-MM-DD" of the first and last day in the country. */
  from?: string;
  to?: string;
  /** One line, e.g. "No visa needed for up to 90 days". */
  summary: string;
  requirements: EntryRequirement[];
  sources: EntrySource[];
}

/** Whether a journey's title already reads "KRK → LIS", so the route needs no line of its own. */
export function titleSaysRoute(item: Item): boolean {
  const { from, to } = item.transport ?? {};
  return !!from && !!to && item.title.trim() === `${from} → ${to}`;
}

/** What it takes to enter the countries on the route, researched on the web for the trip's passports. */
export interface EntryCheck {
  /** The passports and route (`entryRouteKey`) it was checked for: a change makes it out of date. */
  passports: string[];
  routeKey: string;
  checkedAt: string;
  countries: EntryCountry[];
}

export type ExpenseKind = "food" | "transport" | "activity" | "stay" | "shopping" | "other";

export const EXPENSE_KINDS: ExpenseKind[] = ["food", "transport", "activity", "stay", "shopping", "other"];

export const EXPENSE_ICON: Record<ExpenseKind, string> = {
  food: "🍽️",
  transport: "🚕",
  activity: "🎟️",
  stay: "🏨",
  shopping: "🛍️",
  other: "🧾",
};

/** Money spent during the trip that no card holds: meals, taxis, tickets, souvenirs. */
export interface Expense {
  id: string;
  /** The day it was spent on; none for the trip as a whole. */
  dayId?: string;
  /** As written, with its currency: "350 THB". */
  amount: string;
  kind: ExpenseKind;
  note?: string;
  createdAt: string;
  /** The traveller (id) who paid. */
  paidBy?: string;
  /** The travellers (ids) it was for; none: everybody. */
  sharedBy?: string[];
  /** `paidBy` giving money back to `sharedBy`: settles the split, costs the trip nothing. */
  settlement?: boolean;
}

/** Somebody who goes on the trip, for sharing its costs. */
export interface Traveller {
  id: string;
  name: string;
}

export const EMERGENCY_KINDS = ["general", "ambulance", "police", "tourist_police", "fire", "sea_rescue"] as const;
export type EmergencyKind = (typeof EMERGENCY_KINDS)[number];

export interface EmergencyNumber {
  kind: EmergencyKind;
  phone: string;
  /** e.g. "speaks English". */
  note?: string;
}

/** Somebody to call: an embassy, a dive hotline, a decompression chamber. */
export interface EmergencyContact {
  name: string;
  phone: string;
  address?: string;
  note?: string;
  /** Typed in here rather than researched: shown without "checked". */
  typed?: boolean;
}

/** A sentence to show on the screen: in the local language, and what it says. */
export interface EmergencyPhrase {
  local: string;
  meaning: string;
}

/** Whom to call in one country, researched on the web by Claude (or typed in) – never from memory. */
export interface EmergencyCountry {
  /** ISO 3166-1 alpha-2. */
  code: string;
  numbers: EmergencyNumber[];
  /** The embassies or consulates of the travellers' passports. */
  embassies?: EmergencyContact[];
  /** "Please take me to this address." */
  driver?: EmergencyPhrase;
  sources: EntrySource[];
  checkedAt: string;
}

export interface Insurance {
  insurer?: string;
  policy?: string;
  /** The insurer's 24-hour assistance line. */
  phone?: string;
}

/** For the trip's dives: the hotline and the nearest decompression chamber. */
export interface EmergencyDiving {
  hotline?: EmergencyContact;
  chamber?: EmergencyContact;
  sources?: EntrySource[];
  checkedAt?: string;
}

/**
 * What the phone's emergency card shows. Medicines, allergies and relatives are not here on purpose:
 * they stay on the phone they were typed on (mobile/src/health.ts) and never sync.
 */
export interface TripEmergency {
  /** By country code. */
  countries?: Record<string, EmergencyCountry>;
  /** By traveller id; `SOLO` on a trip without named travellers. */
  insurance?: Record<string, Insurance>;
  diving?: EmergencyDiving;
}

export type PackGroup = "documents" | "clothes" | "health" | "tech" | "dive" | "other";

/** One thing to pack: a suggestion (`key`, named in the app's language) or one typed in (`label`). */
export interface PackItem {
  id: string;
  key?: string;
  label?: string;
  group: PackGroup;
  done?: boolean;
  weightG?: number;
  /** Goes in the cabin bag, not the checked one. */
  cabin?: boolean;
  /** The traveller (id) whose bag it is in. */
  who?: string;
  /** From the diver's gear in DiveDeck: as it was last seen there. */
  diveDeck?: { done: boolean; weightG?: number };
}

/** Something to do before the trip that no card or entry rule asks for: "buy a SIM card". */
export interface TripTask {
  id: string;
  title: string;
  /** "YYYY-MM-DD": the last day to do it. */
  due?: string;
  done?: boolean;
  createdAt?: string;
  /** A step of the countdown ticked off (lib/countdown.ts), named by the app and not listed as a task. */
  step?: string;
  /** From DiveDeck's list, and whether it was done there when last seen: a tick on either side reaches the other. */
  diveDeck?: { done: boolean };
}

export interface JournalEntry {
  note: string;
}

/** The region's scene around the logo on the trip list, drawn by Claude (lib/tripCover.ts). */
export interface TripCover {
  /** The sky's colours, top to bottom. */
  sky: [string, string, string];
  /** SVG shapes behind the deck of cards, in a 48 × 48 tile. */
  back: string;
  /** SVG shapes in front of it, on the water. */
  front: string;
}

export interface Trip {
  id: string;
  name: string;
  destination: string;
  /**
   * "YYYY-MM-DD" – date of the first day. Missing while the dates are still open: an early plan whose
   * days (if any) are numbered but not dated, see `timing` and `hasDates`.
   */
  startDate?: string;
  /** While the dates are open: when, roughly, e.g. "spring 2027, about 10 days". */
  timing?: string;
  /** The route in broad strokes – regions and days in each – for an early plan. */
  outline?: OutlineStop[];
  /** Its picture on the trip list; the logo without it. */
  cover?: TripCover;
  /** Free text the AI uses to tailor suggestions, e.g. "snorkeling, viewpoints, local food". */
  interests: string;
  defaultMode: TravelMode;
  /** The currency the trip's costs add up in, and an optional spending limit in it. */
  budget?: TripBudget;
  /** Passports the travellers hold (ISO 3166-1 alpha-2); entry rules are checked for these. */
  passports?: string[];
  entry?: EntryCheck;
  /** What was spent during the trip beyond the bookings, keyed by id. */
  expenses?: Record<string, Expense>;
  /** Who goes, keyed by id. */
  travellers?: Record<string, Traveller>;
  /** Whom to call when something goes wrong. */
  emergency?: TripEmergency;
  /** What to pack, keyed by id. */
  packing?: Record<string, PackItem>;
  /** The traveller's own to-dos, keyed by id. */
  tasks?: Record<string, TripTask>;
  /** The journal: a note on how a day went, by day id. Its photos are kept with the vouchers (lib/journal.ts). */
  journal?: Record<string, JournalEntry>;
  days: Day[];
  ideas: string[];
  items: Record<string, Item>;
  /** Keyed by `legKey(fromId, toId)`. */
  legs: Record<string, Leg>;
  /** `updatedAt` of the phone's copy last merged in on the PC, so the phone knows what the PC has (lib/roundTrip.ts). */
  mergedFrom?: string;
  updatedAt: string;
}

/** Whether the trip has dates yet – an early plan has neither dates nor, perhaps, any days. */
export function hasDates(trip: Pick<Trip, "startDate">): trip is { startDate: string } {
  return !!trip.startDate;
}

export const IDEAS = "ideas";
export type ContainerId = string; // IDEAS or a day id

export function routeTimeKey(t: RouteTime): string {
  return `${t.arriveBy ? "by " : ""}${t.date} ${t.time}`;
}

export function legKey(fromId: string, toId: string): string {
  return `${fromId}>${toId}`;
}

export const ITEM_TYPE_LABEL: Record<ItemType, string> = {
  place: "Place",
  food: "Food & drink",
  activity: "Activity / tour",
  stay: "Stay",
  rental: "Rental (car, scooter, bike)",
  dive: "Dive",
  transport: "Transport",
};

export const ITEM_TYPE_ICON: Record<ItemType, string> = {
  place: "📍",
  food: "🍽️",
  activity: "🎟️",
  stay: "🏨",
  rental: "🔑",
  dive: "🤿",
  transport: "✈️",
};

export const MODE_LABEL: Record<TravelMode, string> = {
  DRIVE: "🚗 Car",
  WALK: "🚶 Walk",
  BICYCLE: "🚲 Bike",
  TRANSIT: "🚌 Transit",
  TWO_WHEELER: "🛵 Scooter",
  FERRY: "⛴️ Ferry",
  BOAT: "🚤 Boat",
  FLIGHT: "✈️ Flight",
};

export const DEFAULT_DURATION_MIN: Record<ItemType, number> = {
  place: 60,
  food: 75,
  activity: 120,
  stay: 15,
  rental: 20,
  dive: 240,
  transport: 60,
};

const TRANSPORT_ICON: Record<TransportKind, string> = {
  flight: "✈️",
  ferry: "⛴️",
  train: "🚆",
  bus: "🚌",
  car_rental: "🚗",
  boat: "🚤",
  other: "🧭",
};

/** Where you set off from after a card: the arrival point of a flight, ferry or train, otherwise the card's place. */
export function leavesFrom(item: Pick<Item, "location" | "transport">): Location | undefined {
  return item.transport?.toLocation ?? item.location;
}

/** Where you head for to get to a card: its meeting point, otherwise the card's place. */
export function headsFor(item: Pick<Item, "location" | "meeting">): Location | undefined {
  return item.meeting?.location ?? item.location;
}

/** Where a card ends when that is not where you head for: a journey's arrival, or the card's place after its meeting point. */
export function leavesElsewhere(item: Pick<Item, "location" | "meeting" | "transport">): LatLng | undefined {
  const at = leavesFrom(item);
  return at && at !== headsFor(item) ? { lat: at.lat, lng: at.lng } : undefined;
}

/** "08:00 · Dive centre": when and where to turn up; undefined without a meeting point. */
export function meetingText({ meeting: m }: Pick<Item, "meeting">): string | undefined {
  return [m?.time, m?.place ?? m?.location?.address].filter(Boolean).join(" · ") || undefined;
}

export function itemIcon(item: Pick<Item, "type" | "transport" | "rental">): string {
  if (item.type === "transport" && item.transport) return TRANSPORT_ICON[item.transport.kind];
  if (item.type === "rental" && item.rental) return RENTAL_VEHICLE_ICON[item.rental.vehicle];
  return ITEM_TYPE_ICON[item.type];
}
