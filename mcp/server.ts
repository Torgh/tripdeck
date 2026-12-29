/**
 * TripDeck MCP server: lets Claude Code / Claude Desktop (or Codex with a ChatGPT plan) plan your
 * trips using your own subscription. No API key needed – the client's model does the thinking,
 * this server exposes your trips, maps search, routing and the dive-safety checks.
 *
 * It reads and writes the same trips as the web app (Google Drive once connected in Settings,
 * ~/.tripdeck/trips otherwise), so changes show up on the board within a few seconds.
 *
 *   claude mcp add --scope user tripdeck -- <path-to-bun> <path-to-tripdeck>/mcp/server.ts
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { auditTrip, type AuditLevel } from "../lib/audit";
import { computeClockNotes, mergeIssues } from "../lib/clock";
import { baggageChecks } from "../lib/baggage";
import { sortedLog, thinProfile } from "../lib/diveLog";
import { prepBasis, prepChanges } from "../lib/divePrep";
import { computeDiveWarnings } from "../lib/diveSafety";
import { EMERGENCY_RESEARCH_GUIDE, emergencyParts, insured, numbersOf, PHONE_NUMBER, SOLO, staysOf } from "../lib/emergency";
import { isSplitDay, participantsOf, splitType, waysOf, whoText } from "../lib/participants";
import {
  carryOverDone,
  COUNTRY_CODES,
  countryName,
  ENTRY_RESEARCH_GUIDE,
  entryRouteKey,
  entryState,
  flag,
  keepFoundLinks,
  normalizeCountries,
  setRequirementDone,
} from "../lib/entry";
import { tripCenter } from "../lib/geo";
import { bestOrder, evaluate, travelMatrix, type OptInput } from "../lib/optimize";
import { guessType, itemFieldsFromPlace } from "../lib/places";
import { defaultModeTo, rentalsOf, VEHICLE_MODE } from "../lib/rentals";
import { codeWatcher, STALE_NOTE } from "../lib/server/codeVersion";
import { HttpError } from "../lib/server/errors";
import { exchangeRates } from "../lib/server/rates";
import { climateLine, regionLabels, regionsOf, tripMonths } from "../lib/climate";
import { ideasForFreeDays } from "../lib/ideaFit";
import { climateAt } from "../lib/server/climate";
import {
  budgetCurrency,
  budgetSummary,
  foreignCurrencies,
  formatMoney,
  parsePrice,
  RATE_CURRENCIES,
  tripBudget,
  tripSpending,
  type Budget,
  type Spending,
} from "../lib/money";
import { PACK_GROUPS, packingProgress, packLabel } from "../lib/packing";
import { tripSummary } from "../lib/summary";
import {
  elevation,
  mapsProvider,
  nearbyPlaces,
  placeDetails,
  OSM_CATEGORIES,
  routeMatrix,
  searchPlaces,
  timeZone,
  type PlaceResult,
} from "../lib/server/maps";
import { saveIfUnchanged } from "../lib/server/tripLock";
import { summaryOf, tripStore } from "../lib/server/tripStore";
import { mergeTrips } from "../lib/merge";
import { ideasByStop, outlineFit, outlineLine, outlineStop, setOutline } from "../lib/outline";
import { nightsOf } from "../lib/stays";
import { dayDate, daysBetween, formatDayLabel, formatDuration, formatHm, isoDate, parseHm } from "../lib/time";
import { computeTripTimeline, durationOf, endText, findBase, freshRoute, getLeg, manualLegMinutes } from "../lib/timeline";
import { ownTasks, todoLabel, tripTodos } from "../lib/todo";
import { transitStepLine } from "../lib/transit";
import * as ops from "../lib/tripOps";
import {
  BOOKING_STATUS_ICON,
  BOOKING_STATUS_LABEL,
  DIVE_PREP_LABEL,
  diveGas,
  divePrepUrl,
  EXPENSE_ICON,
  EXPENSE_KINDS,
  IDEAS,
  isRoutable,
  ITEM_TYPE_LABEL,
  itemIcon,
  headsFor,
  meetingText,
  leavesElsewhere,
  legKey,
  MANUAL_MODES,
  MODE_LABEL,
  RENTAL_VEHICLES,
  ROUTABLE_MODES,
  EMERGENCY_KINDS,
  type ContainerId,
  type DiveLogEntry,
  type EmergencyContact,
  type Expense,
  type ExpenseKind,
  type Item,
  type LatLng,
  type Location,
  type PackItem,
  type RentalVehicle,
  type TourStop,
  type TripEmergency,
  type TripTask,
  type Trip, type TripCover, type PackGroup } from "../lib/types";
import { coverProblem, MAX_DRAWING } from "../lib/tripCover";
import { bookingChoices } from "../lib/sharedBooking";
import { mainPayerOf, isTravellerUsed, travellerNamed, travellersOf, tripSplit } from "../lib/split";
import { withJournalNote } from "../lib/journal";

/**
 * Claude Code cuts instructions off after about 4,000 characters, so this stays short (tested) with what
 * matters most first. How to fill in a field belongs in that field's description.
 */
const INSTRUCTIONS = `TripDeck is the user's trip planner: numbered days of cards (places, food, activities, stays, rentals, dives, transport) plus "Ideas" (day 0) for unscheduled cards. The user sees every change live on a board with a map, so make changes with the tools instead of only describing them.

Safety and honesty:
- Dives: get_trip and every change report no-fly and altitude warnings (DAN guidance: ≥12 h after a single no-deco dive, ≥18 h after repetitive or multi-day diving). Always point them out; they are planning hints, not a substitute for the diver's computer or training.
- Entry rules (visas, passports, arrival forms, driving permits): never present them from memory as certain. Research them on the web for the trip's passports (ask which when not set) and save them with save_entry_check. Offer it when get_trip says they are missing or out of date; set_entry_done once the user says one is sorted.
- Emergency card (save_emergency): only numbers read on official pages. Never ask for or save medicines, allergies or relatives' contacts: they stay on the user's phone.
- Never invent booking numbers, prices, deadlines or what happened on the trip: ask the user.
- Never rewrite notes you have not seen whole: get_trip shows only their start. Read them with get_item, change part with update_item notes_edit or notes_append.

How to work:
- Start with list_trips / get_trip. Refer to cards by item_id.
- After a change, read the warnings in the answer and tell the user about them.
- No picture yet (a new trip, or list_trips / get_trip says so): when the user asks you to create or change that trip, draw it with set_cover afterwards, without asking. When they only ask a question, change nothing.
- Only starting to think about a trip: create_trip without start_date, sketch the route with set_outline, collect Ideas, use climate to choose when to go, then set the dates with update_trip. Without dates, opening days and entry deadlines cannot be checked – say so.
- Places: search_places (by name) or nearby_places (around a card). Add cards with place_query so they get a map pin. On days with time to spare get_trip lists ideas nearby: offer them.
- Before reordering a day call optimize_day, then decide (meals, sunset, heat, opening hours), apply with reorder_day and explain briefly.
- Bookings: with mail tools, find the confirmations and add one card per booking on the right day with provider, reference, times and price. Mention what get_trip lists under "To sort out", deadlines first. No booking number on a confirmation: set booking.no_reference only if the user agrees.
- Money: write prices with their currency. Card prices go in booking (on_site = still to pay there), money spent on the way in add_expense. Mention prices without a currency and a budget over its limit.
- Rentals: one card of type rental on the pick-up day. Flights, ferries, trains: one transport card with its arrival place and local times; no extra leg is needed.
- Public transport: suggest set_leg TRANSIT from airports and stations; get_trip then lists the lines. If nothing runs at that time, suggest a car.
- audit_trip checks the whole plan: run it when asked to check or tidy a trip, or before departure, then fix what the user agrees to.
- With DiveDeck's tools: prepare each dive card there and save the verdict with save_dive_prep; after the dive save_dive_log.
- Things to do that no card covers go in update_tasks; weights and whose bag in update_packing, each airline's limit in transport.bag_kg.
- Answer in the user's language. Keep card titles short. The app itself is in English, Polish or Spanish.`;

const server = new McpServer({ name: "tripdeck", title: "TripDeck", version: "0.3.0" }, { instructions: INSTRUCTIONS });

/** Tells Claude when this server runs older code than is on disk (a `git pull` while it kept running). */
const code = codeWatcher(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));

const store = () => tripStore();

/** Serialises writes so two tool calls never overwrite each other's changes. */
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => undefined);
  return next;
}

async function loadTrip(tripId: string): Promise<Trip> {
  const trip = await store().get(tripId);
  if (!trip) throw new HttpError(404, `No trip with id "${tripId}". Use list_trips.`);
  return trip;
}

/**
 * Read-modify-write of one trip. The web app saves to the same store at the same time (the board
 * stores routes it fetched, the user drags cards), so the save happens under the trip's lock and only
 * if nobody saved in between. If someone did while `fn` ran (place lookups can take a while), both
 * edits are merged – the way the browser merges – instead of one overwriting the other.
 */
async function updateTrip(tripId: string, fn: (trip: Trip) => Trip | Promise<Trip>): Promise<Trip> {
  return exclusive(async () => {
    const base = await loadTrip(tripId);
    let next = ops.touch(ops.tidy(await fn(base)));
    let seen = base;
    for (let attempt = 0; attempt < 5; attempt++) {
      const result = await saveIfUnchanged(store(), next, seen.updatedAt);
      if (result.saved) return next;
      // `seen` is what this edit already includes; merge in what changed after it.
      next = ops.touch(mergeTrips(seen, next, result.current));
      seen = result.current;
    }
    throw new HttpError(409, "The trip keeps changing in the app – try again in a moment.");
  });
}

/** updateTrip, and what the change did to the plan (see planEffects) to add to the answer. */
async function changePlan(tripId: string, fn: (trip: Trip) => Trip | Promise<Trip>): Promise<{ trip: Trip; effects: string }> {
  let before: Trip | undefined;
  const trip = await updateTrip(tripId, (t) => fn((before = t)));
  return { trip, effects: planEffects(before!, trip) };
}

function containerFor(trip: Trip, day: number): ContainerId {
  if (day === 0) return IDEAS;
  const d = trip.days[day - 1];
  if (!d) throw new HttpError(400, `Day ${day} does not exist (trip has ${trip.days.length} days; 0 = Ideas).`);
  return d.id;
}

function requireItem(trip: Trip, itemId: string): Item {
  const item = trip.items[itemId];
  if (!item) throw new HttpError(404, `No card with id "${itemId}" in this trip.`);
  return item;
}

// ---------- Rendering ----------

function placeLine(p: PlaceResult, from?: LatLng): string {
  const bits = [
    `${p.name} [place_id ${p.placeId}]`,
    p.primaryType,
    p.rating ? `★${p.rating.toFixed(1)} (${p.userRatingCount ?? 0})` : undefined,
    from ? `${haversineKm(from, p).toFixed(1)} km away` : undefined,
    p.address,
    p.weekdayHours?.length ? `hours: ${p.weekdayHours.join("; ")}` : undefined,
    p.editorialSummary,
    `(${p.lat.toFixed(5)}, ${p.lng.toFixed(5)})`,
  ];
  return `- ${bits.filter(Boolean).join(" · ")}`;
}

function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const s =
    Math.sin(toRad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

const taskLine = (task: TripTask) => `- ${task.done ? "☑️" : "☐"} ${task.title}${task.due ? ` (by ${task.due})` : ""}${task.diveDeck ? " · from DiveDeck" : ""} [${task.id}]`;

/** How much of a card's notes get_trip shows; get_item shows them whole. */
const NOTES_PREVIEW = 200;

function itemLine(trip: Trip, item: Item, fullNotes = false): string {
  const bits: string[] = [];
  const who = whoText(trip, participantsOf(trip, item));
  if (who) bits.push(`only ${who}`);
  if (item.dive) {
    bits.push(
      `${item.dive.dives} dive(s)${item.dive.maxDepthM ? `, max ${item.dive.maxDepthM} m` : ""}, ${diveGas(item.dive)}${item.dive.site ? `, site ${item.dive.site}` : ""}${item.dive.center ? `, with ${item.dive.center}` : ""}`,
    );
    const prep = item.dive.prep;
    if (item.dive.siteLocation) bits.push(`dive site at (${item.dive.siteLocation.lat.toFixed(5)}, ${item.dive.siteLocation.lng.toFixed(5)})`);
    if (item.dive.log?.length) bits.push(`dived: ${sortedLog(item.dive.log).map((d) => `${d.start ? `${d.start} ` : ""}${d.maxDepthM} m, ${d.durationMin} min`).join(" / ")}`);
    if (item.dive.endedAt) bits.push(`really ended ${item.dive.endedAt}`);
    const changed = prepChanges(trip, item);
    if (changed.length) bits.push(`⚠️ prepared for an older plan (changed: ${changed.join(", ")})`);
    if (prep?.first) bits.push(`only DiveDeck's first check from the log: ${prep.status === "ready" ? "nothing against it" : prep.summary} – not prepared yet`);
    else if (prep) bits.push(`dive prep: ${DIVE_PREP_LABEL[prep.status].toLowerCase()} – ${prep.summary}${prep.url ? ` (${prep.url})` : ""}${prep.details ? " · full text saved" : " · no full text (details) yet"}`);
  }
  if (item.transport) {
    const to = item.transport.toLocation;
    bits.push(
      `${item.transport.kind}${item.transport.number ? ` ${item.transport.number}` : ""}${item.transport.from || item.transport.to ? ` ${item.transport.from ?? "?"} → ${item.transport.to ?? "?"}` : ""}${to ? ` · arrives at ${to.address ?? ""} (${to.lat.toFixed(5)}, ${to.lng.toFixed(5)})` : ""}`,
    );
  }
  if (item.startUnsure && item.startTime) bits.push("⚠️ start time not confirmed yet");
  if (item.transport?.bagKg || item.transport?.cabinKg) {
    bits.push(`baggage per person: ${[item.transport.bagKg && `${item.transport.bagKg} kg`, item.transport.cabinKg && `cabin ${item.transport.cabinKg} kg`].filter(Boolean).join(" + ")}`);
  }
  if (item.meeting) {
    const at = item.meeting.location;
    bits.push(`meet: ${meetingText(item) ?? ""}${at ? ` (${at.lat.toFixed(5)}, ${at.lng.toFixed(5)})` : ""}`);
  }
  if (item.stay) {
    bits.push(`${item.stay.nights} night(s)`);
    if (item.stay.checkIn) bits.push(`check-in from ${item.stay.checkIn}`);
    if (item.stay.checkOut) bits.push(`check-out by ${item.stay.checkOut}`);
    if (item.stay.phone) bits.push(`phone ${item.stay.phone}`);
    if (item.stay.localName || item.stay.localAddress) bits.push(`locally: ${[item.stay.localName, item.stay.localAddress].filter(Boolean).join(", ")}`);
  }
  if (item.rental) {
    const r = item.rental;
    bits.push(
      `${r.vehicle} rental, ${r.days} day(s)${r.returnTime ? `, return by ${r.returnTime}` : ""}${r.returnPlace ? ` at ${r.returnPlace}` : ""}`,
    );
  }
  if (item.tour?.stops.length) bits.push(`tour visits: ${item.tour.stops.map((s) => s.name).join(" → ")}`);
  if (item.booking?.partOf) bits.push(`part of the booking on [${item.booking.partOf}]`);
  if (item.booking?.provider || item.booking?.reference || item.booking?.price) {
    bits.push(
      `booked: ${[item.booking.provider, item.booking.reference, item.booking.price].filter(Boolean).join(" ")}${item.booking.paid ? " (paid)" : ""}`,
    );
  }
  if (item.booking?.noReference && !item.booking.reference) bits.push("no booking number (the operator gives none)");
  if (item.booking?.onSite) bits.push(`to pay on site: ${item.booking.onSite}${item.booking.cash ? " (cash only)" : ""}`);
  if (item.booking?.sharedByAll && who) bits.push("price shared by everybody");
  if (item.booking?.status) bits.push(`status: ${BOOKING_STATUS_ICON[item.booking.status]} ${BOOKING_STATUS_LABEL[item.booking.status]}`);
  if (item.booking?.bookBy) bits.push(`book by ${item.booking.bookBy}`);
  if (item.location) {
    bits.push(
      `📍 ${item.location.address ?? ""} (${item.location.lat.toFixed(5)}, ${item.location.lng.toFixed(5)})${item.location.elevationM != null ? ` ${Math.round(item.location.elevationM)} m a.s.l.` : ""}`,
    );
  } else bits.push("no location");
  if (item.notes && !fullNotes) {
    const flat = item.notes.replace(/\s+/g, " ");
    bits.push(
      flat.length > NOTES_PREVIEW
        ? `notes: ${flat.slice(0, NOTES_PREVIEW)}… (${flat.length - NOTES_PREVIEW} more characters – get_item shows them all)`
        : `notes: ${flat}`,
    );
  }
  return bits.join(" · ");
}

/** What the emergency card has and lacks. A policy's number is not repeated here: that it is saved is enough. */
function emergencyLines(trip: Trip): string[] {
  if (!staysOf(trip).length && !trip.emergency) return [];
  const contact = (c: EmergencyContact | undefined) => (c ? `${c.name} ${c.phone}` : "");
  const lines = emergencyParts(trip).map((part) => {
    switch (part.kind) {
      case "numbers":
        return `Numbers in ${countryName(part.code)}: ${numbersOf(trip, part.code).map((n) => `${n.kind} ${n.phone}`).join(", ") || "missing"}`;
      case "embassy":
        return `Embassy in ${countryName(part.code)}: ${trip.emergency?.countries?.[part.code]?.embassies?.map(contact).join(", ") || "missing"}`;
      case "stays":
        return `Stays with a phone and an address a driver can read: ${part.ready} of ${part.total}`;
      case "insurance":
        return `Insurance: ${insured(trip).map((p) => `${p.name ? `${p.name} ` : ""}${p.insurance?.policy ? "policy saved" : "no policy"}`).join(", ")}`;
      case "hotline":
      case "chamber":
        return `Diving ${part.kind}: ${contact(trip.emergency?.diving?.[part.kind]) || "missing"}`;
    }
  });
  return ["## Emergency card (save_emergency)", ...lines.map((l) => `- ${l}`), ""];
}

function budgetLines(b: Budget): string[] {
  if (!b.lines.length && !b.noCurrency.length && !b.limit) return [];
  const m = (n: number) => formatMoney(n, b.currency);
  const lines = ["## Budget", `Total ${budgetSummary(b)} (${b.currency}${b.ratesDate ? `, ECB rates of ${b.ratesDate}` : ""})`];
  const days = b.byDay.map((n, i) => (n > 0 ? `day ${i + 1} ${m(n)}` : "")).filter(Boolean);
  if (b.tripWide > 0) lines.push(`Whole trip (tickets on several days, e.g. a return flight): ${m(b.tripWide)}`);
  if (days.length) lines.push(`Per day (stays spread over their nights): ${days.join(", ")}`);
  if (b.unconverted.length) lines.push(`⚠️ Not in the total – no exchange rate for ${b.unconverted.join(", ")}`);
  for (const { item, text } of b.noCurrency) lines.push(`⚠️ Price without a currency, not counted: ${item.title} [${item.id}] "${text}"`);
  for (const need of b.cash) {
    const days = need.byDay.map((d) => `day ${d.dayIndex + 1} ${formatMoney(d.amount, need.currency)}`).join(", ");
    lines.push(`💵 Cash to bring: ${formatMoney(need.amount, need.currency)} (${days})`);
  }
  if (b.ideas.length) {
    lines.push(`Ideas with a price (not counted): ${b.ideas.map((l) => `${l.item.title} ${formatMoney(l.price.amount, l.price.currency ?? b.currency)}`).join(", ")}`);
  }
  return [...lines, ""];
}

/**
 * The budget and what was spent so far, with today's rates when there are prices in other currencies;
 * without the rates, those aren't converted.
 */
async function moneyOf(trip: Trip): Promise<{ budget: Budget; spending: Spending }> {
  const base = budgetCurrency(trip);
  const rates = foreignCurrencies(trip, base).length ? await exchangeRates(base).catch(() => undefined) : undefined;
  const budget = tripBudget(trip, rates);
  return { budget, spending: tripSpending(trip, budget, rates) };
}

/** Expenses and spent against planned, for get_trip; nothing until an expense is entered. */
function spendingLines(s: Spending): string[] {
  if (!s.lines.length && !s.noCurrency.length) return [];
  const m = (n: number) => formatMoney(n, s.currency);
  const lines = [
    "## Spent during the trip",
    `Spent ${m(s.spent)} of ${m(s.planned)} planned (bookings paid ${m(s.spent - s.expenses)} + expenses ${m(s.expenses)})`,
  ];
  for (const l of s.lines) {
    const amount = l.money.currency ? formatMoney(l.money.amount, l.money.currency, "en", true) : l.expense.amount;
    lines.push(
      `- ${EXPENSE_ICON[l.expense.kind]} ${amount}${l.expense.note ? ` ${l.expense.note}` : ""} · ${l.dayIndex !== undefined ? `day ${l.dayIndex + 1}` : "whole trip"} [expense ${l.expense.id}]`,
    );
  }
  if (s.unconverted.length) lines.push(`⚠️ Not in the total – no exchange rate for ${s.unconverted.join(", ")}`);
  for (const e of s.noCurrency) lines.push(`⚠️ Expense without a currency, not counted: "${e.amount}" [expense ${e.id}]`);
  return [...lines, ""];
}

/** Who travels, and who owes whom. */
function splitLines(trip: Trip, budget: Budget, spending: Spending): string[] {
  const names = travellersOf(trip).map((p) => p.name);
  if (!names.length) return [];
  const m = (n: number) => formatMoney(n, budget.currency);
  const split = tripSplit(trip, budget, spending);
  return [
    `## Travellers: ${names.join(", ")}${mainPayerOf(trip) ? ` (${mainPayerOf(trip)!.name} paid unless said otherwise)` : ""}`,
    ...(split?.balances.map((b) => `- ${b.traveller.name} paid ${m(b.paid)}, share ${m(b.share)}`) ?? []),
    ...(split?.transfers.map((x) => `💸 ${x.from.name} owes ${x.to.name} ${m(x.amount)}`) ?? []),
    ...(split?.unassigned ? [`ℹ️ Not split: ${m(split.unassigned)} without who paid it (update_trip main_payer, add_expense paid_by, booking.paid_by)`] : []),
    "",
  ];
}

/** The saved entry check: one line per country, its warnings and what is still to do (also under To sort out). */
function entryLines(trip: Trip): string[] {
  const passports = trip.passports?.length ? trip.passports.map((c) => countryName(c)).join(", ") : "not set";
  const state = entryState(trip);
  if (!trip.entry) {
    return ["## Entry & paperwork", `Passports: ${passports}. Not checked yet – research it and save it with save_entry_check.`, ""];
  }
  const lines = ["## Entry & paperwork", `Passports: ${passports} · checked ${trip.entry.checkedAt.slice(0, 10)}`];
  if (state.kind === "stale") lines.push(`⚠️ Out of date: ${state.reasons.join(" and ")} – research it again and save_entry_check`);
  for (const c of trip.entry.countries) {
    lines.push(`${flag(c.code)} ${c.name}${c.transit ? " (transit)" : ""}${c.from ? ` ${c.from}${c.to && c.to !== c.from ? `→${c.to}` : ""}` : ""}: ${c.summary}`);
    c.requirements.forEach((r, i) => {
      if (r.level === "warn") lines.push(`   ⚠️ ${r.title}${r.details ? ` – ${r.details}` : ""}`);
      if (r.level === "action") {
        lines.push(`   ${r.done ? "☑️ done:" : "📝"} ${r.title} [${c.code} ${i + 1}]${r.dueBy ? ` (by ${r.dueBy})` : ""}${r.url ? ` ${r.url}` : ""}`);
      }
    });
  }
  return [...lines, ""];
}

/** The route outline, how it fits the days, and the ideas near each stop. */
function outlineLines(trip: Trip): string[] {
  if (!trip.outline?.length) return [];
  const fit = outlineFit(trip);
  const ideas = ideasByStop(trip);
  const lines = ["## Route outline", `${outlineLine(trip.outline)} (days) · ${fit.outline} days`];
  if (fit.kind === "long") lines.push(`⚠️ The outline needs ${fit.outline} days, the trip has ${fit.days} – set_outline make_days adds them.`);
  if (fit.kind === "short") lines.push(`ℹ️ The outline fills ${fit.outline} of the ${fit.days} days.`);
  for (const stop of trip.outline) {
    const near = ideas.get(stop.id) ?? [];
    lines.push(
      `- ${stop.name}: ${stop.days} day(s)${stop.location ? ` (${stop.location.lat.toFixed(3)}, ${stop.location.lng.toFixed(3)})` : " · not located"}${near.length ? ` · ideas nearby: ${near.map((i) => `${i.title} [${i.id}]`).join(", ")}` : ""}`,
    );
  }
  return [...lines, ""];
}

/** "2027-05-01 → 2027-05-10 (10 days)", or for an early plan its open dates and rough timing. */
function datesLine(trip: Trip): string {
  const days = `${trip.days.length} ${trip.days.length === 1 ? "day" : "days"}`;
  if (!trip.startDate) {
    const when = trip.timing ? `roughly: ${trip.timing}` : "no rough timing yet";
    return `dates open (${when}; ${trip.days.length ? `${days}, undated` : "no days yet – cards wait in Ideas"})`;
  }
  return `${trip.startDate} → ${isoDate(dayDate(trip.startDate, trip.days.length - 1))} (${days})`;
}

/** " · 0.9 kg · cabin bag · Ala". */
function packBits(trip: Trip, p: PackItem): string {
  const bits = [p.weightG && `${p.weightG / 1000} kg`, p.cabin && "cabin bag", p.who && trip.travellers?.[p.who]?.name];
  return bits.filter(Boolean).map((b) => ` · ${b}`).join("");
}

/** The bags against each journey's limit. */
function bagLines(trip: Trip): string[] {
  return baggageChecks(trip).map(
    (c) =>
      `${c.overG ? "⚠️" : "✅"} ${c.item.title}: ${c.who ? `${trip.travellers?.[c.who]?.name}, ` : ""}${c.bag === "hold" ? "checked" : "cabin"} ${(c.g / 1000).toFixed(1)} of ${c.limitG / 1000} kg${c.overG ? ` – ${(c.overG / 1000).toFixed(1)} kg too heavy` : ""}`,
  );
}

/** Asks Claude for the picture; the app itself cannot draw one. */
const NO_COVER =
  "No picture yet, only the logo. When the user asks you to create or change this trip, also draw one with set_cover, without asking; not when they only ask a question.";

function renderTrip(trip: Trip, budget?: Budget, spending?: Spending): string {
  const timelines = computeTripTimeline(trip);
  const diveWarnings = mergeIssues(computeDiveWarnings(trip, timelines), computeClockNotes(trip, timelines));
  const rentals = rentalsOf(trip);
  const lines: string[] = [];
  const rentsDefault = Object.values(trip.items).some(
    (i) => i.type === "rental" && i.rental && VEHICLE_MODE[i.rental.vehicle] === trip.defaultMode,
  );
  lines.push(
    `# ${trip.name} [trip_id ${trip.id}]`,
    `${trip.destination} · ${datesLine(trip)} · default travel: ${MODE_LABEL[trip.defaultMode]}${rentsDefault ? " while rented, 🚗 Car otherwise" : ""}`,
    `Interests: ${trip.interests || "not set"}`,
    ...(trip.cover ? [] : [NO_COVER]),
    "",
  );
  if (!trip.startDate) {
    lines.push(
      "## Early plan – dates open",
      "Help narrow it down: save the rough timing (update_trip timing), sketch the route with set_outline (regions × days; make_days lays it over the days) and collect places as Ideas (add_item day 0). Once the dates are known, set start_date and end_date.",
      "",
    );
  }
  lines.push(...outlineLines(trip));
  const todos = tripTodos(trip);
  if (todos.length) lines.push("## To sort out", ...todos.map((t) => `- ${todoLabel(t)}${t.kind === "task" ? ` [${t.task.id}]` : ""}`), "");
  const finished = ownTasks(trip).filter((task) => task.done);
  if (finished.length) lines.push("## Own to-dos done", ...finished.map(taskLine), "");
  if (budget) lines.push(...budgetLines(budget));
  if (spending) lines.push(...spendingLines(spending));
  if (budget && spending) lines.push(...splitLines(trip, budget, spending));
  lines.push(...entryLines(trip));
  lines.push(...emergencyLines(trip));
  const packing = Object.values(trip.packing ?? {});
  if (packing.length) lines.push("## Packing list", ...packing.map((p) => `- ${p.done ? "☑️" : "☐"} ${packLabel(p, trip, "en")}${p.diveDeck ? " · from DiveDeck" : ""}${packBits(trip, p)} [${p.id}]`), ...bagLines(trip), "");
  const journal = trip.days.flatMap((d, i) => (trip.journal?.[d.id] ? [`- Day ${i + 1}: ${trip.journal[d.id].note.replace(/\s+/g, " ")}`] : []));
  if (journal.length) lines.push("## Journal", ...journal, "");
  const nights = nightsOf(trip);
  const freeDays = new Map(ideasForFreeDays(trip, timelines).map((f) => [f.dayIndex, f]));
  // Said once, above the days, instead of on every leg planned from a typical week.
  const daysAt = lines.length;
  let sampled = false;

  timelines.forEach((tl, d) => {
    const day = trip.days[d];
    lines.push(`## Day ${d + 1}${tl.date ? ` · ${formatDayLabel(tl.date)}` : ""}${day.label ? ` · ${day.label}` : ""} (starts ${day.startTime})`);
    if (tl.base) lines.push(`Wakes up at: ${tl.base.title} [${tl.base.id}]`);
    for (const r of rentals[d]) {
      if (r.phase === "during") lines.push(`Has rental: ${r.rental.title} [${r.rental.id}] until ${r.returnLabel}`);
      if (r.phase === "return") {
        lines.push(
          `Return rental today: ${r.rental.title} [${r.rental.id}]${r.rental.rental?.returnTime ? ` by ${r.rental.rental.returnTime}` : ""}`,
        );
      }
    }
    if (!tl.entries.length) lines.push("(empty)");
    tl.entries.forEach((e, n) => {
      const item = trip.items[e.itemId];
      // One way in for each part of the group that comes from somewhere else.
      for (const way of waysOf({ entries: [e] })) {
        if (!way.fromId || way.legMin == null) continue;
        const leg = getLeg(trip, way.fromId, e.itemId);
        const names = e.ways ? whoText(trip, way.who) : undefined;
        const from = trip.items[way.fromId];
        lines.push(
          `   ↓ ${names ? `${names} from ${from?.title}: ` : ""}${MODE_LABEL[leg.mode]} ${formatDuration(way.legMin)}${way.legEstimated ? " (estimate)" : ""}${way.exitMin ? ` · after ${way.exitMin} min to leave the airport` : ""}`,
        );
        const rides = from && freshRoute(trip, from, item);
        if (rides?.transit?.length) {
          lines.push(
            `     via ${rides.transit.map((s) => transitStepLine(s)).join(" → ")}${rides.walkMin ? ` · 🚶 ${rides.walkMin} min on foot` : ""}${rides.sampledOn ? " · typical week" : rides.at ? ` · timetable for ${rides.at}` : ""}`,
          );
          if (rides.sampledOn) sampled = true;
        }
      }
      lines.push(
        `${n + 1}. ${itemIcon(item)} ${item.title} [${item.id}] ${e.fixed ? "🔒" : "~"}${formatHm(e.start)}–${endText(e)} · ${ITEM_TYPE_LABEL[item.type]} · ${itemLine(trip, item)}`,
      );
      for (const issue of [...e.issues, ...(diveWarnings.get(item.id) ?? [])]) {
        lines.push(`   ${issue.level === "warn" ? "⚠️" : "ℹ️"} ${issue.message}`);
      }
    });
    if (tl.entries.length) {
      lines.push(`${tl.travelMin >= 1 ? `Travel ${formatDuration(tl.travelMin)} · ` : ""}ends ~${formatHm(tl.endMin)}${tl.back ? ` · back at ${trip.items[tl.back.itemId]?.title} ~${formatHm(tl.back.end)}` : ""}`);
    }
    const night = nights[d];
    if (night?.kind === "stay") lines.push(`Night: ${night.stay.title} [${night.stay.id}] (night ${night.night} of ${night.nights})`);
    if (night?.kind === "transport") lines.push(`Night: on the way – ${night.item.title} [${night.item.id}]`);
    if (night?.kind === "none") lines.push("Night: ⚠️ nowhere to sleep yet");
    const free = freeDays.get(d);
    if (free) {
      lines.push(
        `💡 Time to spare – ideas nearby: ${free.ideas.map((n) => `${n.item.title} [${n.item.id}] ${n.km < 1 ? "<1" : Math.round(n.km)} km`).join(", ")}`,
      );
    }
    lines.push("");
  });

  if (sampled) {
    lines.splice(
      daysAt,
      0,
      "Public transport: the timetables for these dates are not published yet, so legs marked \"typical week\" are planned on the same weekday of a recent week – check them closer to the trip.",
      "",
    );
  }
  lines.push("## Ideas (unscheduled, day 0)");
  if (!trip.ideas.length) lines.push("(empty)");
  for (const id of trip.ideas) {
    const item = trip.items[id];
    if (item)
      lines.push(`- ${itemIcon(item)} ${item.title} [${item.id}] · ${ITEM_TYPE_LABEL[item.type]} · ${itemLine(trip, item)}`);
  }
  return lines.join("\n");
}

/** The plan's warnings, nights without a bed and when each day ends, to compare before and after a change. */
function planState(trip: Trip) {
  const timelines = computeTripTimeline(trip);
  const more = mergeIssues(computeDiveWarnings(trip, timelines), computeClockNotes(trip, timelines));
  const nights = nightsOf(trip);
  return {
    issues: timelines.flatMap((tl) =>
      tl.entries.flatMap((e) =>
        [...e.issues, ...(more.get(e.itemId) ?? [])].map((issue) => ({
          key: `${e.itemId}|${issue.message}`,
          // The same warning with other times or hours in it is still there, not cleared.
          kind: `${e.itemId}|${issue.message.replace(/\d+/g, "#")}`,
          line: `${issue.level === "warn" ? "⚠️" : "ℹ️"} Day ${tl.dayIndex + 1}, ${trip.items[e.itemId].title}: ${issue.message}`,
        })),
      ),
    ),
    noBed: new Set(trip.days.filter((_, i) => nights[i]?.kind === "none").map((d) => d.id)),
    ends: new Map(timelines.filter((tl) => tl.entries.length).map((tl) => [tl.dayId, tl])),
  };
}

const MAX_EFFECTS = 8;

/** What a change did to the plan: warnings that are new or read differently, how many went, when the days end now. */
function planEffects(before: Trip, after: Trip): string {
  const was = planState(before);
  const now = planState(after);
  const known = new Set(was.issues.map((i) => i.key));
  const left = new Set(now.issues.map((i) => i.kind));
  // Warnings before notes, so the cut never hides one behind a note.
  const fresh = now.issues
    .filter((i) => !known.has(i.key))
    .map((i) => i.line)
    .sort((a, b) => Number(b.startsWith("⚠️")) - Number(a.startsWith("⚠️")));
  const cleared = was.issues.filter((i) => !left.has(i.kind)).length;
  const dayNumbers = after.days.flatMap((d, i) => (now.noBed.has(d.id) && !was.noBed.has(d.id) ? [i + 1] : []));
  const ends = after.days.flatMap((d, i) => {
    const tl = now.ends.get(d.id);
    if (!tl || tl.endMin === was.ends.get(d.id)?.endMin) return [];
    return [`day ${i + 1} ~${formatHm(tl.endMin)}${tl.entries.some((e) => e.legEstimated && e.legMin) ? " (travel estimated)" : ""}`];
  });
  return [
    ends.length ? `Now ends: ${ends.slice(0, MAX_EFFECTS).join(", ")}${ends.length > MAX_EFFECTS ? ", …" : ""}.` : "",
    fresh.length ? `New or changed warnings:\n${fresh.slice(0, MAX_EFFECTS).join("\n")}` : "",
    fresh.length > MAX_EFFECTS ? `… and ${fresh.length - MAX_EFFECTS} more – see get_trip.` : "",
    dayNumbers.length ? `⚠️ Nowhere to sleep now: night of day ${dayNumbers.join(", ")}.` : "",
    cleared ? `Warnings cleared: ${cleared}.` : "",
  ]
    .filter(Boolean)
    .map((line) => `\n${line}`)
    .join("");
}

/** Whether a call changes anything besides naming what it is about: `{}` and missing fields do not. */
function changesSomething(fields: Record<string, unknown>): boolean {
  return Object.values(fields).some(
    (v) => v !== undefined && !(v && typeof v === "object" && !Array.isArray(v) && !Object.values(v).some((x) => x !== undefined)),
  );
}

/** A sign-in that has run out is renewed in the app, which may not be running. */
function whereToFix(err: unknown): string {
  if (!(err instanceof HttpError) || err.code !== "cloudExpired") return "";
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  return ` The user does it at http://localhost:3000/settings (Google Drive › Reconnect). If that page does not open, TripDeck is not running: start it with "bun run dev" in ${root}.`;
}

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

/**
 * Turns thrown errors into readable tool errors instead of protocol failures, and adds a note when the
 * code on disk is newer than this server's – the likely cause of an error, and worth a restart anyway.
 */
function tool<A>(fn: (args: A) => Promise<string>) {
  const stale = (t: string) => (code.changed() ? `${t}\n\n${STALE_NOTE}` : t);
  return async (args: A) => {
    try {
      return text(stale(await fn(args)));
    } catch (err) {
      return { ...text(stale(`Error: ${(err as Error).message}${whereToFix(err)}`)), isError: true };
    }
  };
}

// ---------- Shared schemas ----------

const tripId = z.string().describe("Trip id from list_trips.");
const dayNumber = z.number().int().min(0).describe("Day number starting at 1; 0 = Ideas (unscheduled).");
const TIME_HINT = "Use a time from 00:00 to 23:59, as HH:MM";
const hhmm = z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, TIME_HINT);
/** A time, or "" to clear it. */
const hhmmOrEmpty = z.string().regex(/^(([01]?\d|2[0-3]):[0-5]\d)?$/, TIME_HINT);

/** A day that exists: 2026-02-30 and 2026-13-01 have the right shape but are no dates. */
function isRealDay(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
}
const DAY_HINT = "Use a date that exists, as YYYY-MM-DD";
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, DAY_HINT).refine(isRealDay, DAY_HINT);
/** A date, or "" to clear it. */
const isoDayOrEmpty = z
  .string()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/, DAY_HINT)
  .refine((day) => !day || isRealDay(day), DAY_HINT);
const modes = z.enum([...ROUTABLE_MODES, ...MANUAL_MODES]);

const cardFields = {
  title: z.string().min(1).max(120).optional(),
  type: z.enum(["place", "food", "activity", "stay", "rental", "dive", "transport"]).optional(),
  place_query: z
    .string()
    .max(200)
    .optional()
    .describe('Find the location by name, e.g. "Blue Grotto, Malta". The best match sets the coordinates.'),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  place_id: z
    .string()
    .max(300)
    .optional()
    .describe("The exact place from search_places or nearby_places ([place_id …]), instead of place_query"),
  start_time: hhmmOrEmpty
    .optional()
    .describe('Fixed start time (HH:MM). Omit to flow after the previous card; "" removes a fixed time.'),
  start_unsure: z
    .boolean()
    .optional()
    .describe("The start time is only a guess until the operator confirms it: To sort out lists it. false once it is confirmed"),
  duration_min: z.number().int().min(0).max(1440).optional(),
  notes: z.string().max(2000).optional(),
  who: z
    .array(z.string().max(40))
    .max(20)
    .optional()
    .describe("When the group splits up: the travellers taking part (names from update_trip travellers). Leave out for everybody; [] makes it everybody's again. Not for stays and rentals"),
  dive: z
    .object({
      dives: z.number().int().min(1).max(5),
      max_depth_m: z.number().min(0).max(150).optional(),
      gas: z.enum(["air", "nitrox", "trimix"]).optional().describe("The kind of gas; the exact mix goes in mix"),
      mix: z.string().max(40).optional().describe('The mix once known: "EAN32", "Tx 18/45". "" removes it.'),
      site: z.string().max(120).optional(),
      site_place_query: z.string().max(200).optional().describe("Where the dive site itself is, found by name, when the card's place is the dive centre or pier"),
      site_place_id: z.string().max(300).optional(),
      site_lat: z.number().min(-90).max(90).optional().describe("With site_lng: the dive site's position. The map shows it and the waves are forecast there"),
      site_lng: z.number().min(-180).max(180).optional(),
      center: z.string().max(120).optional(),
      ended_at: hhmmOrEmpty.optional().describe("HH:MM the last dive really ended, once the diver says so: no-fly time counts from it"),
    })
    .optional(),
  transport: z
    .object({
      kind: z
        .enum(["flight", "ferry", "train", "bus", "car_rental", "boat", "other"])
        .describe("Rented vehicles are cards of type rental, not car_rental"),
      from: z.string().max(80).optional(),
      to: z.string().max(80).optional(),
      number: z.string().max(40).optional(),
      airport_min: z.number().int().min(0).max(600).optional().describe("Flights: minutes to be at the airport before departure (120 when not set)"),
      exit_min: z.number().int().min(0).max(600).optional().describe("Flights: minutes from landing to leaving the airport – passports, bags (45 when not set)"),
      bag_kg: z.number().min(0).max(200).optional().describe("Baggage limit per person, kg (checked, or everything on a boat); 0 clears it. The packing list is held against it"),
      cabin_kg: z.number().min(0).max(200).optional().describe("Cabin bag limit per person, kg; 0 clears it"),
      to_place_id: z.string().max(300).optional().describe("Where it arrives, by a place_id from search_places"),
      to_place_query: z
        .string()
        .max(200)
        .optional()
        .describe("Where it arrives, e.g. 'Don Mueang Airport'. The card's own place is the departure."),
      to_lat: z.number().min(-90).max(90).optional(),
      to_lng: z.number().min(-180).max(180).optional(),
      arrival_time: hhmm
        .optional()
        .describe("Local arrival time as on the ticket; sets the card's length from start_time"),
      arrival_next_day: z.boolean().optional().describe("It arrives the day after it leaves"),
    })
    .optional()
    .describe(
      "Flights, ferries, trains (type transport): the card's place_query is where it departs, start_time the departure, both times local as on the ticket. The way to the next card starts at the arrival.",
    ),
  stay_nights: z.number().int().min(1).max(60).optional(),
  stay_check_in: hhmm.optional().describe("Stays: earliest check-in time"),
  stay_check_out: hhmm.optional().describe("Stays: latest check-out time"),
  stay_phone: z.string().max(40).optional().describe('Stays: reception\'s phone, for the emergency card; "" clears it'),
  stay_local_name: z.string().max(160).optional().describe("Stays: its name in the local language and script, to show to a driver"),
  stay_local_address: z.string().max(300).optional().describe("Stays: its address in the local language and script"),
  rental: z
    .object({
      vehicle: z.enum(RENTAL_VEHICLES as [RentalVehicle, ...RentalVehicle[]]),
      days: z.number().int().min(1).max(90).describe("Rental length; it goes back on the day `days` after pick-up."),
      return_time: hhmm.optional(),
      return_place: z.string().max(120).optional().describe("Only when it goes back somewhere else."),
    })
    .optional()
    .describe("Rentals (type rental): put the card on the pick-up day with start_time = pick-up time."),
  meeting: z
    .object({
      time: hhmmOrEmpty.optional(),
      place: z.string().max(120).optional().describe('Its name or how to find it: "Dive centre", "in front of the church"'),
      place_query: z.string().max(200).optional().describe("Find it by name, for the route and navigation"),
      place_id: z.string().max(300).optional().describe("By a place_id from search_places"),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
    })
    .nullable()
    .optional()
    .describe(
      "Where and when to turn up, when it differs from the card's own place and start (a dive centre at 07:30 for a boat at 08:30). Put it here, not in the notes: travel times, warnings, navigation and reminders go by it. null removes it.",
    ),
  tour_stops: z
    .array(
      z.object({
        name: z.string().min(1).max(120),
        place_query: z.string().max(200).optional().describe("Find the stop by name, e.g. \"Valladolid, Yucatán\"."),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
      }),
    )
    .max(20)
    .optional()
    .describe(
      "Organised tours (type activity): the places the tour visits, in order. The card's own place is the pick-up / meeting point. Replaces the list; [] clears it.",
    ),
  booking: z
    .object({
      part_of: z
        .string()
        .optional()
        .describe(
          "One booking on several cards (a 3-day dive package, a two-museum pass): the item_id of the card that holds the number, price and status. Set only this on the other cards, so the price counts once; \"\" makes it a booking of its own",
        ),
      provider: z.string().max(60).optional(),
      reference: z.string().max(80).optional(),
      url: z.string().max(500).optional(),
      price: z.string().max(60).optional().describe('As written, with the currency: "€189", "1 500 THB"'),
      paid: z.boolean().optional().describe("Already paid"),
      paid_by: z.string().max(40).optional().describe('The traveller who paid it (a name from update_trip travellers); "" clears it'),
      on_site: z
        .string()
        .max(60)
        .optional()
        .describe('Still to pay at the place itself, with the currency: "600 MXN" (a cenote entrance, a park fee); "" clears it'),
      shared_by_all: z.boolean().optional().describe("Everybody shares the price although only some take part (who)"),
      cash: z.boolean().optional().describe("The place takes only cash for on_site"),
      book_by: isoDayOrEmpty
        .optional()
        .describe(
          'YYYY-MM-DD: the last day to book or confirm it (seats sell out, the operator\'s deadline). To sort out lists it by this date; "" clears it',
        ),
      no_reference: z
        .boolean()
        .optional()
        .describe(
          "The operator gives no booking number: the confirmation has none. Only when the user agrees, after you saw the confirmation; it stops To sort out asking for the number. false undoes it",
        ),
      status: z
        .enum(["confirmed", "pending", "todo"])
        .optional()
        .describe("confirmed; pending = paid or requested but not confirmed yet; todo = still to book"),
    })
    .optional(),
};

/** The id of the traveller of that name. */
function travellerId(trip: Trip, name: string): string {
  const found = travellerNamed(trip, name);
  if (found) return found.id;
  const names = travellersOf(trip).map((p) => p.name).join(", ");
  throw new HttpError(400, `No traveller "${name}" (${names || "none yet"}) – add them with update_trip travellers.`);
}

type CardArgs = { [K in keyof typeof cardFields]?: z.infer<(typeof cardFields)[K]> };

/** What the search tools showed, so a place_id can be used whatever the maps source. */
const shownPlaces = new Map<string, PlaceResult>();
function remember(places: PlaceResult[]): PlaceResult[] {
  for (const p of places) shownPlaces.set(p.placeId, p);
  return places;
}

async function placeById(id: string): Promise<PlaceResult> {
  const found = shownPlaces.get(id);
  if (found) return found;
  if (id.startsWith("osm:")) throw new HttpError(404, `Place ${id} is not known any more – search again, or give lat and lng.`);
  return placeDetails(id);
}

const asLocation = (p: PlaceResult): Location => ({ lat: p.lat, lng: p.lng, address: p.address, placeId: p.placeId });

/** Applies tool arguments to a card, resolving place_query to coordinates. */
async function applyCard(trip: Trip, base: Item, a: CardArgs): Promise<{ item: Item; matched?: string }> {
  if ((a.lat == null) !== (a.lng == null)) throw new HttpError(400, "Give lat and lng together.");
  const item: Item = { ...base };
  let matched: string | undefined;
  if (a.place_id || a.place_query) {
    const [place] = a.place_id ? [await placeById(a.place_id)] : await searchPlaces(a.place_query!, { bias: tripCenter(trip), maxResults: 1 });
    if (!place)
      throw new HttpError(404, `No place found for "${a.place_query}". Try a more specific query or lat/lng.`);
    Object.assign(item, itemFieldsFromPlace(place));
    if (!a.type && !base.title) item.type = guessType(place);
    if (!item.title) item.title = place.name;
    matched = `${place.name}${place.address ? `, ${place.address}` : ""}`;
  } else if (a.lat != null && a.lng != null) {
    item.location = { lat: a.lat, lng: a.lng };
    item.place = undefined;
  }
  if (a.title) item.title = a.title;
  if (a.type) item.type = a.type;
  if (a.start_time !== undefined) item.startTime = a.start_time || undefined;
  if (a.start_unsure !== undefined) item.startUnsure = a.start_unsure || undefined;
  if (!item.startTime) item.startUnsure = undefined;
  if (a.duration_min !== undefined) item.durationMin = a.duration_min;
  if (a.notes !== undefined) item.notes = a.notes || undefined;
  if (a.who) {
    if (a.who.length && !splitType(item.type)) throw new HttpError(400, "Stays and rentals are always for everybody.");
    const ids = new Set(a.who.map((name) => travellerId(trip, name)));
    // Everybody named one by one is still everybody.
    item.who = ids.size && ids.size < travellersOf(trip).length ? [...ids] : undefined;
  }
  // Nested details change field by field: what is left out stays, "" clears a text.
  const keep = <T>(given: T | undefined, old: T | undefined) => (given === undefined ? old : given);
  const keepText = (given: string | undefined, old: string | undefined) => (given === undefined ? old : given.trim() || undefined);
  if (a.dive) {
    if ((a.dive.site_lat == null) !== (a.dive.site_lng == null)) throw new HttpError(400, "Give site_lat and site_lng together.");
    let siteLocation = item.dive?.siteLocation;
    if (a.dive.site_place_id) siteLocation = asLocation(await placeById(a.dive.site_place_id));
    else if (a.dive.site_place_query) {
      const [place] = await searchPlaces(a.dive.site_place_query, { bias: item.location ?? tripCenter(trip), maxResults: 1 });
      if (!place) throw new HttpError(404, `No place found for the dive site "${a.dive.site_place_query}".`);
      siteLocation = asLocation(place);
    } else if (a.dive.site_lat != null) siteLocation = { lat: a.dive.site_lat, lng: a.dive.site_lng! };
    item.dive = {
      ...item.dive,
      siteLocation,
      endedAt: keepText(a.dive.ended_at, item.dive?.endedAt),
      dives: a.dive.dives,
      maxDepthM: keep(a.dive.max_depth_m, item.dive?.maxDepthM),
      gas: a.dive.gas ?? item.dive?.gas ?? "air",
      mix: keepText(a.dive.mix, item.dive?.mix),
      site: keepText(a.dive.site, item.dive?.site),
      center: keepText(a.dive.center, item.dive?.center),
      // The preparation belongs to the coach (save_dive_prep), not to the card's details.
      prep: item.dive?.prep,
    };
  } else if (item.type === "dive" && !item.dive) item.dive = { dives: 2, gas: "air" };
  if (a.transport) {
    const { to_place_query, to_place_id, to_lat, to_lng, arrival_time, arrival_next_day, airport_min, exit_min, bag_kg, cabin_kg, ...details } = a.transport;
    let toLocation: Location | undefined = item.transport?.toLocation;
    if (to_place_id) toLocation = asLocation(await placeById(to_place_id));
    else if (to_place_query) {
      const [place] = await searchPlaces(to_place_query, { bias: tripCenter(trip), maxResults: 1 });
      if (!place) throw new HttpError(404, `No place found for arrival "${to_place_query}".`);
      toLocation = { lat: place.lat, lng: place.lng, address: place.address, placeId: place.placeId };
    } else if (to_lat != null && to_lng != null) toLocation = { lat: to_lat, lng: to_lng };
    item.transport = {
      kind: details.kind,
      from: keepText(details.from, item.transport?.from),
      to: keepText(details.to, item.transport?.to),
      number: keepText(details.number, item.transport?.number),
      airportMin: keep(airport_min, item.transport?.airportMin),
      exitMin: keep(exit_min, item.transport?.exitMin),
      bagKg: keep(bag_kg, item.transport?.bagKg) || undefined,
      cabinKg: keep(cabin_kg, item.transport?.cabinKg) || undefined,
      toLocation,
    };
    if (arrival_time) {
      const leaves = parseHm(item.startTime);
      if (leaves === undefined) throw new HttpError(400, "arrival_time needs the departure as start_time.");
      item.durationMin = parseHm(arrival_time)! + (arrival_next_day ? 1440 : 0) - leaves;
      if (item.durationMin < 0) throw new HttpError(400, "It arrives before it leaves – set arrival_next_day.");
    }
  } else if (item.type === "transport" && !item.transport) item.transport = { kind: "other" };
  const local = [a.stay_phone, a.stay_local_name, a.stay_local_address];
  if (local.some((v) => v !== undefined) && item.type !== "stay") throw new HttpError(400, "stay_phone and stay_local_… are for cards of type stay.");
  if (a.stay_phone && !PHONE_NUMBER.test(a.stay_phone.trim())) throw new HttpError(400, `Not a phone number: "${a.stay_phone}".`);
  if (a.stay_nights || a.stay_check_in || a.stay_check_out || local.some((v) => v !== undefined)) {
    item.stay = {
      ...item.stay,
      nights: a.stay_nights ?? item.stay?.nights ?? 1,
      checkIn: a.stay_check_in ?? item.stay?.checkIn,
      checkOut: a.stay_check_out ?? item.stay?.checkOut,
      phone: keepText(a.stay_phone, item.stay?.phone),
      localName: keepText(a.stay_local_name, item.stay?.localName),
      localAddress: keepText(a.stay_local_address, item.stay?.localAddress),
    };
  } else if (item.type === "stay" && !item.stay) item.stay = { nights: 1 };
  if (a.rental) {
    item.rental = {
      ...item.rental,
      vehicle: a.rental.vehicle,
      days: a.rental.days,
      returnTime: keep(a.rental.return_time, item.rental?.returnTime),
      returnPlace: keepText(a.rental.return_place, item.rental?.returnPlace),
    };
  } else if (item.type === "rental" && !item.rental) item.rental = { vehicle: "car", days: 1 };
  if (a.meeting === null) item.meeting = undefined;
  else if (a.meeting) {
    const m = a.meeting;
    let location = item.meeting?.location;
    if (m.place_id) location = asLocation(await placeById(m.place_id));
    else if (m.place_query) {
      const [place] = await searchPlaces(m.place_query, { bias: item.location ?? tripCenter(trip), maxResults: 1 });
      if (!place) throw new HttpError(404, `No place found for the meeting point "${m.place_query}".`);
      location = { lat: place.lat, lng: place.lng, address: place.address, placeId: place.placeId };
    } else if (m.lat != null && m.lng != null) location = { lat: m.lat, lng: m.lng };
    const meeting = { time: keepText(m.time, item.meeting?.time), place: keepText(m.place, item.meeting?.place), location };
    item.meeting = Object.values(meeting).some(Boolean) ? meeting : undefined;
  }
  if (a.tour_stops) {
    const stops: TourStop[] = [];
    for (const s of a.tour_stops) {
      if (s.place_query) {
        const [place] = await searchPlaces(s.place_query, { bias: item.location ?? tripCenter(trip), maxResults: 1 });
        if (!place) throw new HttpError(404, `No place found for tour stop "${s.place_query}".`);
        stops.push({ name: s.name, location: { lat: place.lat, lng: place.lng, address: place.address, placeId: place.placeId } });
      } else {
        stops.push({ name: s.name, location: s.lat != null && s.lng != null ? { lat: s.lat, lng: s.lng } : undefined });
      }
    }
    item.tour = stops.length ? { stops } : undefined;
  }
  if (a.booking) {
    const { on_site, book_by, no_reference, part_of, paid_by, shared_by_all, ...rest } = a.booking;
    if (part_of) {
      if (!bookingChoices(trip, item.id).some((i) => i.id === part_of)) {
        throw new HttpError(400, `part_of ${part_of}: not a card with a booking of its own (or other cards are part of this one).`);
      }
      item.booking = { partOf: part_of, onSite: item.booking?.onSite, cash: item.booking?.cash, ...(rest.cash !== undefined && { cash: rest.cash }) };
    } else {
      item.booking = { ...item.booking, ...rest };
      if (part_of === "") item.booking.partOf = undefined;
    }
    if (paid_by !== undefined) item.booking.paidBy = paid_by ? travellerId(trip, paid_by) : undefined;
    if (no_reference !== undefined) item.booking.noReference = no_reference || undefined;
    if (shared_by_all !== undefined) item.booking.sharedByAll = shared_by_all || undefined;
    if (on_site !== undefined) item.booking.onSite = on_site || undefined;
    if (book_by !== undefined) item.booking.bookBy = book_by || undefined;
  }
  if (!item.title) item.title = "Untitled";

  // Elevation feeds the dive altitude checks, so only look it up on trips with dives (best-effort).
  const hasDives = item.type === "dive" || Object.values(trip.items).some((i) => i.type === "dive");
  if (hasDives && item.location && item.location.elevationM === undefined) {
    try {
      item.location = { ...item.location, elevationM: await elevation(item.location) };
    } catch {
      // the board retries elevation later
    }
  }
  // Time zones show when the clocks change on a journey (best-effort, needs Google).
  if (item.type === "transport") {
    const zone = async (loc?: Location) => {
      if (!loc || loc.timeZone !== undefined) return loc;
      try {
        return { ...loc, timeZone: await timeZone(loc) };
      } catch {
        return loc; // the board looks it up later
      }
    };
    item.location = await zone(item.location);
    if (item.transport?.toLocation) item.transport = { ...item.transport, toLocation: await zone(item.transport.toLocation) };
  }
  return { item, matched };
}

// ---------- Tools ----------

server.registerTool(
  "list_trips",
  {
    title: "List trips",
    description: "All of the user's trips with ids, destinations and dates, plus where they are stored.",
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  tool(async () => {
    // The listing has what is shown; only trips saved before it did (on Drive) are downloaded.
    const trips = (
      await Promise.all(
        (await store().list()).map(async (s) =>
          s.days !== undefined && s.cards !== undefined
            ? s
            : store()
                .get(s.id)
                .then((t) => t && summaryOf(t)),
        ),
      )
    ).filter((t) => !!t);
    const where = store().location;
    if (!trips.length) return `No trips yet (storage: ${where}). Create one with create_trip.`;
    return [
      `Storage: ${where}. Maps data: ${mapsProvider() === "google" ? "Google" : "OpenStreetMap"}.`,
      ...trips
        // Dated trips by start; early plans with open dates after them.
        .sort((a, b) => (a.startDate ?? "~").localeCompare(b.startDate ?? "~"))
        .map(
          (t) =>
            `- ${t.name} [trip_id ${t.id}] · ${t.destination ?? ""} · ${t.startDate ? `${t.startDate}, ${t.days} days` : `dates open${t.days ? `, ${t.days} undated days` : ""}`} · ${t.cards} cards${t.cover ? "" : " · no picture yet"}`,
        ),
      ...(trips.some((t) => !t.cover) ? [NO_COVER] : []),
    ].join("\n");
  }),
);

server.registerTool(
  "get_trip",
  {
    title: "Get trip plan",
    description:
      "The full plan: every day with cards in order, estimated times, travel legs, bookings, locations, and timing / dive-safety warnings. Card ids in [brackets].",
    inputSchema: { trip_id: tripId },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  tool(async ({ trip_id }) => {
    const trip = await loadTrip(trip_id);
    const { budget, spending } = await moneyOf(trip);
    return renderTrip(trip, budget, spending);
  }),
);

server.registerTool(
  "get_item",
  {
    title: "Get card",
    description:
      "One card in full: its day, details and the whole of its notes (get_trip shows only their start). Read it before changing notes you have not seen whole.",
    inputSchema: { trip_id: tripId, item_id: z.string() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  tool(async ({ trip_id, item_id }) => {
    const trip = await loadTrip(trip_id);
    const item = requireItem(trip, item_id);
    const day = trip.days.findIndex((d) => d.itemIds.includes(item.id));
    const where = day >= 0 ? `day ${day + 1}` : "Ideas";
    return [
      `${itemIcon(item)} ${item.title} [${item.id}] · ${where} · ${ITEM_TYPE_LABEL[item.type]}${item.startTime ? ` · starts ${item.startTime}` : ""}${item.durationMin ? ` · ${formatDuration(item.durationMin)}` : ""}`,
      itemLine(trip, item, true),
      "",
      item.notes ? `Notes:\n${item.notes}` : "No notes.",
    ].join("\n");
  }),
);

server.registerTool(
  "create_trip",
  {
    title: "Create trip",
    description:
      "Creates a new trip with empty days. Leave out start_date for an early plan whose dates are not decided yet: it gets `days` undated days (none by default, the cards wait in Ideas) and an optional rough timing; set the dates later with update_trip.",
    inputSchema: {
      name: z.string().min(1).max(120),
      destination: z.string().min(1).max(120),
      start_date: isoDay
        .optional()
        .describe("YYYY-MM-DD of day 1. Omit while the dates are open"),
      days: z
        .number()
        .int()
        .min(0)
        .max(60)
        .optional()
        .describe("Number of days; required with start_date (at least 1). Without it: 0 or the days the user expects"),
      timing: z
        .string()
        .max(120)
        .optional()
        .describe("Only without start_date: when, roughly, in the user's words, e.g. 'spring 2027, about 10 days'"),
      interests: z.string().max(300).optional().describe("Used for suggestions, e.g. 'diving, viewpoints, local food'"),
      default_mode: z.enum(ROUTABLE_MODES).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  tool(async (a) => {
    if (a.start_date && !a.days) throw new HttpError(400, "days (at least 1) is required with start_date.");
    const trip = ops.createTrip({
      name: a.name,
      destination: a.destination,
      startDate: a.start_date,
      days: a.days,
      timing: a.start_date ? undefined : a.timing,
      interests: a.interests,
      defaultMode: a.default_mode,
    });
    await exclusive(() => store().put(trip));
    return `Created "${trip.name}" [trip_id ${trip.id}]: ${datesLine(trip)}. ${NO_COVER}`;
  }),
);

server.registerTool(
  "update_trip",
  {
    title: "Update trip",
    description:
      "Changes trip details, changes the date range (end_date adds or removes days at the end; cards from removed days move to Ideas), adds days at the end, sets the start time of a day, sets the budget currency and spending limit, or the travellers' passports. For an early plan with open dates: timing saves when, roughly; start_date with end_date (or with the undated days it has) gives it dates; dates_open: true opens the dates of a dated trip again (its days stay, undated).",
    inputSchema: {
      trip_id: tripId,
      name: z.string().max(120).optional(),
      destination: z.string().max(120).optional(),
      start_date: isoDay.optional(),
      end_date: isoDay
        .optional()
        .describe("Last day of the trip. Without it, changing start_date keeps the number of days"),
      timing: z
        .string()
        .max(120)
        .optional()
        .describe("While the dates are open: when, roughly, e.g. 'May or June 2027, 8–10 days'; empty clears it"),
      dates_open: z
        .boolean()
        .optional()
        .describe("true: the dates are not decided (any more) – removes start_date, keeps the days undated"),
      interests: z.string().max(300).optional(),
      default_mode: z.enum(ROUTABLE_MODES).optional(),
      add_days: z.number().int().min(1).max(30).optional(),
      budget_currency: z.enum(RATE_CURRENCIES).optional().describe("The currency the trip's prices add up in"),
      budget_limit: z.number().min(0).optional().describe("Spending limit in the budget currency; 0 removes it"),
      passports: z
        .array(z.enum(COUNTRY_CODES as [string, ...string[]]))
        .max(5)
        .optional()
        .describe("Passports the travellers hold, ISO 3166-1 alpha-2 (e.g. ['PL']); entry rules are checked for these"),
      travellers: z
        .array(z.string().trim().min(1).max(40))
        .max(20)
        .optional()
        .describe("Names of everybody who shares the costs, the user included; replaces the list. Then say who paid: main_payer for most of it, add_expense paid_by and booking.paid_by for the rest"),
      main_payer: z
        .string()
        .max(40)
        .optional()
        .describe('The traveller who paid for most of it: whatever names no payer counts as theirs, so only the exceptions need paid_by; "" clears it'),
      day_start: z
        .object({ day: z.number().int().min(1), time: hhmm })
        .optional()
        .describe("When a given day starts"),
      day_label: z
        .object({ day: z.number().int().min(1), label: z.string().max(60) })
        .optional()
        .describe("Where a given day is, e.g. 'Hanoi' (shown in its header); '' clears it"),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  tool(async (a) => {
    const { trip_id, ...fields } = a;
    if (!changesSomething(fields)) throw new HttpError(400, "Nothing to change: give at least one field besides trip_id.");
    const { trip, effects } = await changePlan(trip_id, (t) => {
      if (a.dates_open && (a.start_date || a.end_date)) {
        throw new HttpError(400, "dates_open cannot be combined with start_date or end_date.");
      }
      let next: Trip = {
        ...t,
        name: a.name ?? t.name,
        destination: a.destination ?? t.destination,
        interests: a.interests ?? t.interests,
        defaultMode: a.default_mode ?? t.defaultMode,
        passports: a.passports ?? t.passports,
      };
      if (a.budget_currency || a.budget_limit !== undefined) {
        next.budget = {
          ...t.budget,
          currency: a.budget_currency ?? budgetCurrency(t),
          ...(a.budget_limit !== undefined && { limit: a.budget_limit > 0 ? a.budget_limit : undefined }),
        };
      }
      if (a.travellers) {
        const kept = a.travellers.map((name) => travellerNamed(t, name) ?? { id: ops.newId(), name });
        const gone = travellersOf(t).find((p) => !kept.some((k) => k.id === p.id) && isTravellerUsed(t, p.id));
        if (gone) throw new HttpError(400, `${gone.name} paid for something or shares an expense – change that first.`);
        next.travellers = Object.fromEntries(kept.map((p) => [p.id, p]));
      }
      if (a.main_payer !== undefined) {
        next.budget = { ...next.budget, mainPayer: a.main_payer ? travellerId(next, a.main_payer) : undefined };
      }
      if (a.dates_open) next = ops.clearDates(next, a.timing ?? next.timing);
      else if (a.timing !== undefined && !(a.start_date ?? next.startDate)) next = ops.clearDates(next, a.timing);
      const startDate = a.start_date ?? next.startDate;
      if (a.end_date && !startDate) throw new HttpError(400, "The dates are open: give start_date together with end_date.");
      if (startDate && (a.start_date || a.end_date)) {
        const count = a.end_date ? daysBetween(startDate, a.end_date) + 1 : next.days.length;
        if (!a.end_date && count < 1) throw new HttpError(400, "This early plan has no days yet: give end_date with start_date.");
        if (count < 1 || count > 60) throw new HttpError(400, "end_date must be on or after the first day, at most 60 days later");
        next = ops.setDates(next, startDate, count);
      }
      if (a.add_days) next = { ...next, days: [...next.days, ...Array.from({ length: a.add_days }, ops.newDay)] };
      if (a.day_start) {
        const id = containerFor(next, a.day_start.day);
        next = { ...next, days: next.days.map((d) => (d.id === id ? { ...d, startTime: a.day_start!.time } : d)) };
      }
      if (a.day_label) {
        const id = containerFor(next, a.day_label.day);
        const label = a.day_label.label.trim();
        next = {
          ...next,
          days: next.days.map((d) => {
            if (d.id !== id) return d;
            const { label: _old, ...rest } = d;
            return label ? { ...rest, label } : rest;
          }),
        };
      }
      return next;
    });
    const moved = a.destination && trip.cover ? " If this is another region, draw its picture again with set_cover." : "";
    return `Updated. "${trip.name}": ${datesLine(trip)}.${moved}${effects}`;
  }),
);

server.registerTool(
  "set_cover",
  {
    title: "Draw the trip's picture",
    description: `Draws the trip's picture on the trip list, on the computer and the phone: the TripDeck logo (deck of cards with a pin, sea) in a scene with one to three motifs typical of the trip's region – a landmark, a boat, a plant, a landscape people recognise at once. TripDeck adds the cards and the sea; you draw what is around them. Replaces the picture there is.

The tile is 48 × 48 (y down) and is shown at 48 pixels: few, large, flat shapes in 2–3 shades each, no outlines, no text. Layers, bottom to top: sky, back, sea (from y 36 down), cards (x 20–41, y 9–33), nearer sea (from y 41 down), front.
- sky: three colours top to bottom, a sunset or the region's own light, strong enough for the white cards.
- back: the main motif, standing on the water line (draw it down to y 40) in the free space left of the cards, x 0–20 and y 4–40; lower hills may also show on the right, x 38–48.
- front: something on the water or the shore, y 26–47, left or along the bottom, not over the pin (x 31–38, y 11–20). May be empty.
Shapes: path, rect, circle, ellipse, line, polyline, polygon, g. Colours are hex. No style, class, id, gradients or images. At most ${MAX_DRAWING} characters a layer.

Example, Thailand (golden chedi, long-tail boat): sky ["#fbbf24","#f97316","#be185d"], back '<path d="M10 4l.9 12c.3 3 1.3 4 2.6 6.300c1.300 2.300 1.900 4.700 2 6.700H4.500c.1-2 .7-4.400 2-6.700C7.800 20 8.800 19 9.100 16z" fill="#fcd34d"/><path d="M10 4l.9 12c.3 3 1.300 4 2.600 6.300c1.300 2.300 1.900 4.700 2 6.700H10z" fill="#f59e0b"/><path d="M3.400 29h13.200v2.500H3.400z" fill="#fde68a"/><path d="M2 31.500h16V34H2z" fill="#fbbf24"/><path d="M.5 34h19v6H.5z" fill="#fde68a"/>', front '<path d="M3 39.500c9 2.600 21 2.600 29.500.4 3.400-.9 5.600-3.400 7-7.400l1.600.5c-.8 5.600-3 9.700-6.300 11.500H9.500C6.300 43.500 4.200 41.700 3 39.500z" fill="#7c2d12"/><path d="M3 39.500c9 2.600 21 2.600 29.500.4l-.5 1.500c-8.500 2-19.500 2-28-.4z" fill="#fdba74"/>'.`,
    inputSchema: {
      trip_id: tripId,
      sky: z.array(z.string()).length(3).describe("Hex colours, top to bottom"),
      back: z.string().max(MAX_DRAWING).describe("SVG shapes behind the cards"),
      front: z.string().max(MAX_DRAWING).default("").describe("SVG shapes in front of them"),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  tool(async ({ trip_id, sky, back, front }) => {
    const cover: TripCover = { sky: sky as TripCover["sky"], back, front };
    const problem = coverProblem(cover);
    if (problem) throw new HttpError(400, `The picture was not saved – ${problem}.`);
    const trip = await updateTrip(trip_id, (t) => ({ ...t, cover }));
    return `Saved the picture of "${trip.name}".`;
  }),
);

server.registerTool(
  "set_outline",
  {
    title: "Sketch the route",
    description:
      "Saves the trip's route in broad strokes: the regions or towns in order and how many days in each, e.g. Hanoi 3 → Ha Long Bay 2 → Hoi An 4. Good for an early plan, before the days are planned; each stop is located on the map (and for the climate and the ideas nearby). Replaces the outline; [] removes it. make_days lays it over the days: adds days up to the outline's total (never removes any) and labels each day with its stop.",
    inputSchema: {
      trip_id: tripId,
      stops: z
        .array(
          z.object({
            name: z.string().min(1).max(60),
            days: z.number().int().min(1).max(60),
            place_query: z
              .string()
              .max(200)
              .optional()
              .describe("Where it is, when the name alone is ambiguous, e.g. 'Hoi An, Vietnam'. Default: the name and the destination"),
            lat: z.number().min(-90).max(90).optional(),
            lng: z.number().min(-180).max(180).optional(),
          }),
        )
        .max(20),
      make_days: z.boolean().optional().describe("Also add the days and label them with the stops"),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  tool(async (a) => {
    const unlocated: string[] = [];
    const trip = await updateTrip(a.trip_id, async (t) => {
      const center = tripCenter(t);
      const stops = await Promise.all(
        a.stops.map(async (s) => {
          if (s.lat != null && s.lng != null) return outlineStop(s.name, s.days, { lat: s.lat, lng: s.lng });
          const old = t.outline?.find((o) => o.name === s.name.trim() && o.location);
          if (old && !s.place_query) return { ...outlineStop(s.name, s.days, old.location), id: old.id };
          const [place] = await searchPlaces(s.place_query ?? `${s.name}, ${t.destination}`, { bias: center, maxResults: 1 }).catch(
            () => [],
          );
          if (!place) unlocated.push(s.name);
          return outlineStop(s.name, s.days, place ? { lat: place.lat, lng: place.lng } : undefined);
        }),
      );
      return setOutline(t, stops, { days: a.make_days });
    });
    if (!trip.outline) return "Removed the outline.";
    const fit = outlineFit(trip);
    return [
      `Outline: ${outlineLine(trip.outline)} – ${fit.outline} days${a.make_days ? `; the trip now has ${fit.days} days, labelled` : fit.kind === "long" ? ` (the trip has ${fit.days} – make_days adds them)` : ""}.`,
      unlocated.length ? `Not found on the map: ${unlocated.join(", ")} – give a place_query.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }),
);

server.registerTool(
  "add_item",
  {
    title: "Add card",
    description:
      "Adds a card (place, food, activity, stay, rental, dive or transport) to a day or to Ideas. Use place_query (or lat/lng) so it appears on the map. Stays: set stay_nights on the check-in day; later days then start from it. Rentals: put the card on the pick-up day and set rental.days. Organised tours: place = pick-up point, tour_stops = places visited.",
    inputSchema: {
      trip_id: tripId,
      day: dayNumber,
      position: z.number().int().min(1).optional().describe("1-based position in the day; default: at the end"),
      ...cardFields,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  tool(async (a) => {
    if (!a.title?.trim() && !a.place_query?.trim()) throw new HttpError(400, "Give the card a title or a place_query.");
    let summary = "";
    const { effects } = await changePlan(a.trip_id, async (t) => {
      const { item, matched } = await applyCard(t, { id: ops.newId(), type: a.type ?? "place", title: "" }, a);
      summary = `Added ${itemIcon(item)} "${item.title}" [${item.id}] to ${a.day === 0 ? "Ideas" : `day ${a.day}`}${matched ? ` – located at ${matched}` : item.location ? "" : " (no location)"}.`;
      return ops.addItem(t, item, containerFor(t, a.day), a.position ? a.position - 1 : undefined);
    });
    return summary + effects;
  }),
);

/** Other cards of the same operator that still have the place this one just left: usually they move too. */
function sameOperator(trip: Trip, before: Item, after: Item): string {
  const old = before.meeting?.location ?? (before.meeting?.place ? undefined : before.location);
  const oldPlace = before.meeting?.place?.trim().toLowerCase();
  const now = after.meeting?.location ?? after.location;
  const moved = (old && now && haversineKm(old, now) > 0.1) || (oldPlace && oldPlace !== after.meeting?.place?.trim().toLowerCase());
  const operators = (i: Item) => [i.booking?.provider, i.dive?.center].flatMap((n) => (n?.trim() ? [n.trim().toLowerCase()] : []));
  const mine = operators(after);
  if (!moved || !mine.length) return "";
  const others = Object.values(trip.items).filter((i) => {
    if (i.id === after.id || !operators(i).some((o) => mine.includes(o))) return false;
    const at = i.meeting?.location ?? i.location;
    return (old && at && haversineKm(old, at) <= 0.1) || (!!oldPlace && i.meeting?.place?.trim().toLowerCase() === oldPlace);
  });
  return others.length ? `\nThe same operator still has the old place on: ${others.map((i) => `"${i.title}" [${i.id}]`).join(", ")}. Ask whether they change too.` : "";
}

/** Applies notes_edit and notes_append to a card's notes; refuses an edit that does not match exactly once. */
function editNotes(notes: string, edits: { old: string; new: string }[], append?: string): string {
  let out = notes;
  for (const e of edits) {
    const at = out.indexOf(e.old);
    if (at < 0) throw new HttpError(400, `notes_edit: "${e.old}" is not in the notes. Read them whole with get_item.`);
    if (out.indexOf(e.old, at + 1) >= 0)
      throw new HttpError(400, `notes_edit: "${e.old}" occurs more than once in the notes – include more of the text around it.`);
    out = out.slice(0, at) + e.new + out.slice(at + e.old.length);
  }
  if (append) out = out.trimEnd() ? `${out.trimEnd()}\n${append}` : append;
  if (out.length > 2000) throw new HttpError(400, `The notes would be ${out.length} characters long; the limit is 2000.`);
  return out;
}

server.registerTool(
  "update_item",
  {
    title: "Update card",
    description: "Changes a card's fields. Only the given fields change. Use place_query or lat/lng to relocate it.",
    inputSchema: {
      trip_id: tripId,
      item_id: z.string(),
      ...cardFields,
      notes: cardFields.notes.describe(
        "Replaces all of the notes. get_trip shows only their start: to change part of them use notes_edit or notes_append, or read them whole with get_item first.",
      ),
      notes_edit: z
        .array(
          z.object({
            old: z.string().min(1).describe("Text in the notes now; it must occur exactly once"),
            new: z.string().describe("What replaces it; empty deletes it"),
          }),
        )
        .min(1)
        .max(20)
        .optional()
        .describe("Changes part of the notes and keeps the rest, applied in order. Not together with notes."),
      notes_append: z
        .string()
        .min(1)
        .max(2000)
        .optional()
        .describe("Adds text at the end of the notes, on a new line. Not together with notes."),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  tool(async ({ notes_edit, notes_append, ...a }) => {
    if (a.notes !== undefined && (notes_edit || notes_append))
      throw new HttpError(400, "Give either notes (replaces them all) or notes_edit / notes_append, not both.");
    const { trip_id: _trip, item_id: _item, ...fields } = a;
    if (!changesSomething({ ...fields, notes_edit, notes_append })) throw new HttpError(400, "Nothing to change: give at least one field besides the ids.");
    let summary = "";
    const { effects } = await changePlan(a.trip_id, async (t) => {
      const base = requireItem(t, a.item_id);
      const notes = notes_edit || notes_append ? editNotes(base.notes ?? "", notes_edit ?? [], notes_append) : a.notes;
      const { item, matched } = await applyCard(t, base, { ...a, notes });
      summary = `Updated "${item.title}"${matched ? ` – now at ${matched}` : ""}.${sameOperator(t, base, item)}`;
      return { ...t, items: { ...t.items, [item.id]: item } };
    });
    return summary + effects;
  }),
);

server.registerTool(
  "move_item",
  {
    title: "Move card",
    description: "Moves a card to another day (or Ideas = 0) and/or position.",
    inputSchema: {
      trip_id: tripId,
      item_id: z.string(),
      day: dayNumber,
      position: z.number().int().min(1).optional().describe("1-based; default: at the end"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  tool(async (a) => {
    let title = "";
    const { effects } = await changePlan(a.trip_id, (t) => {
      title = requireItem(t, a.item_id).title;
      return ops.moveItem(t, a.item_id, containerFor(t, a.day), a.position ? a.position - 1 : undefined);
    });
    return `Moved "${title}" to ${a.day === 0 ? "Ideas" : `day ${a.day}`}${a.position ? `, position ${a.position}` : ""}.${effects}`;
  }),
);

server.registerTool(
  "remove_item",
  {
    title: "Remove card",
    description:
      "Deletes a card from the trip. Prefer moving it to Ideas (move_item day 0) if the user may want it later.",
    inputSchema: { trip_id: tripId, item_id: z.string() },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  tool(async (a) => {
    let title = "";
    const { effects } = await changePlan(a.trip_id, (t) => {
      title = requireItem(t, a.item_id).title;
      return ops.removeItem(t, a.item_id);
    });
    return `Removed "${title}".${effects}`;
  }),
);

server.registerTool(
  "move_day",
  {
    title: "Move day",
    description: "Moves a whole day (all its cards) to another position; dates follow the new order.",
    inputSchema: { trip_id: tripId, from_day: z.number().int().min(1), to_day: z.number().int().min(1) },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  tool(async (a) => {
    const { effects } = await changePlan(a.trip_id, (t) => {
      containerFor(t, a.from_day);
      containerFor(t, a.to_day);
      return ops.moveDay(t, a.from_day - 1, a.to_day - 1);
    });
    return `Moved day ${a.from_day} to position ${a.to_day}.${effects}`;
  }),
);

server.registerTool(
  "reorder_day",
  {
    title: "Reorder day",
    description: "Sets the visiting order of a day. item_ids must list every card of that day exactly once.",
    inputSchema: { trip_id: tripId, day: z.number().int().min(1), item_ids: z.array(z.string()).min(1) },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  tool(async (a) => {
    const { trip, effects } = await changePlan(a.trip_id, (t) => ops.reorderDay(t, containerFor(t, a.day), a.item_ids));
    return `Day ${a.day} reordered: ${a.item_ids.map((id) => trip.items[id]?.title).join(" → ")}.${effects}`;
  }),
);

server.registerTool(
  "set_leg",
  {
    title: "Set travel mode",
    description:
      "Sets how the user travels between two consecutive cards (car, walk, bike, transit, scooter, or ferry/boat/flight with manual minutes). The second card must come right after the first in the plan, or be the stay the day goes back to. TRANSIT is planned for the time in the plan; get_trip then lists the lines under the leg.",
    inputSchema: {
      trip_id: tripId,
      from_item_id: z.string(),
      to_item_id: z.string(),
      mode: modes,
      minutes: z.number().int().min(0).max(2000).optional().describe("Required for FERRY, BOAT and FLIGHT"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  tool(async (a) => {
    if (!isRoutable(a.mode) && a.minutes == null) throw new HttpError(400, `${a.mode} legs need minutes.`);
    const { effects } = await changePlan(a.trip_id, (t) => {
      const from = requireItem(t, a.from_item_id);
      const to = requireItem(t, a.to_item_id);
      // Only legs the plan has: one between other cards would be saved and never shown.
      const legs = computeTripTimeline(t).flatMap((tl) => waysOf(tl)).filter((way) => way.fromId === from.id);
      if (!legs.some((e) => e.itemId === to.id)) {
        const next = [...new Set(legs.map((e) => e.itemId))].map((id) => `"${t.items[id].title}" [${id}]`).join(" or ");
        throw new HttpError(
          400,
          `"${to.title}" does not come right after "${from.title}" in the plan, so there is no leg between them. ${next ? `The way from "${from.title}" goes to ${next}.` : `No way starts at "${from.title}".`} Put the cards in order first (move_item, reorder_day).`,
        );
      }
      const key = legKey(a.from_item_id, a.to_item_id);
      return { ...t, legs: { ...t.legs, [key]: { ...t.legs[key], mode: a.mode, manualMin: a.minutes, auto: false } } };
    });
    return `Leg set to ${MODE_LABEL[a.mode]}${a.minutes != null ? ` (${a.minutes} min)` : ""}.${effects}`;
  }),
);

server.registerTool(
  "search_places",
  {
    title: "Search places",
    description:
      "Finds places by name or description near the trip (or a card / coordinates). Source: Google Places when configured, otherwise OpenStreetMap.",
    inputSchema: {
      query: z.string().min(2).max(200),
      trip_id: z.string().optional().describe("Search around this trip's places"),
      near_item_id: z.string().optional().describe("Search around this card instead; needs trip_id"),
      lat: z.number().min(-90).max(90).optional().describe("With lng: search around this point"),
      lng: z.number().min(-180).max(180).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  tool(async (a) => {
    if ((a.lat == null) !== (a.lng == null)) throw new HttpError(400, "Give lat and lng together.");
    if (a.near_item_id && !a.trip_id) throw new HttpError(400, "near_item_id needs the trip_id of its trip.");
    let note = "";
    let bias: LatLng | undefined = a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : undefined;
    if (!bias && a.trip_id) {
      const trip = await loadTrip(a.trip_id);
      const near = a.near_item_id ? requireItem(trip, a.near_item_id) : undefined;
      if (near && !near.location) note = `"${near.title}" has no location, so this searched around the whole trip.\n`;
      bias = near?.location ?? tripCenter(trip);
    }
    const places = remember(await searchPlaces(a.query, { bias, maxResults: 8 }));
    return note + (places.length ? places.map((p) => placeLine(p, bias)).join("\n") : "No places found.");
  }),
);

server.registerTool(
  "nearby_places",
  {
    title: "What's nearby",
    description: `Notable places around a card or coordinates, by category (${Object.keys(OSM_CATEGORIES).join(", ")}). Most notable first. Pick what fits the traveller's interests and day, then add_item.`,
    inputSchema: {
      trip_id: tripId,
      near_item_id: z.string().optional().describe("Card to search around (default: centre of the trip)"),
      lat: z.number().optional(),
      lng: z.number().optional(),
      radius_km: z.number().min(0.2).max(30).default(5),
      categories: z
        .array(z.enum(Object.keys(OSM_CATEGORIES) as [string, ...string[]]))
        .max(7)
        .optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  tool(async (a) => {
    const trip = await loadTrip(a.trip_id);
    const center =
      a.lat != null && a.lng != null
        ? { lat: a.lat, lng: a.lng }
        : a.near_item_id
          ? requireItem(trip, a.near_item_id).location
          : tripCenter(trip);
    if (!center)
      throw new HttpError(400, "No location to search around – give near_item_id with a location, or lat/lng.");
    const existing = new Set(
      Object.values(trip.items)
        .map((i) => i.location?.placeId)
        .filter(Boolean),
    );
    const places = (
      remember(await nearbyPlaces({ center, radiusM: a.radius_km * 1000, categories: a.categories, maxResults: 20 }))
    ).filter((p) => !existing.has(p.placeId));
    return places.length
      ? `${places.length} places within ${a.radius_km} km (already-planned ones excluded):\n${places.map((p) => placeLine(p, center)).join("\n")}`
      : "Nothing found – try a larger radius or other categories.";
  }),
);

server.registerTool(
  "optimize_day",
  {
    title: "Optimize day (travel times)",
    description:
      "Computes real travel times between a day's cards and the fastest order that keeps fixed start times and opening hours. Does not change the plan: decide the final order (meals, sunsets, heat…) and apply it with reorder_day.",
    inputSchema: { trip_id: tripId, day: z.number().int().min(1), mode: modes.optional() },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  tool(async (a) => {
    const trip = await loadTrip(a.trip_id);
    const dayIndex = a.day - 1;
    const day = trip.days[dayIndex];
    if (!day) throw new HttpError(400, `Day ${a.day} does not exist.`);
    if (isSplitDay(computeTripTimeline(trip)[dayIndex])) {
      return "The group splits up on that day, so there is no single fastest order. Use the times and ways per person in get_trip and decide with the user.";
    }
    const items = day.itemIds.map((id) => trip.items[id]).filter(Boolean);
    const located = items.filter((i) => i.location);
    if (located.length < 2) return "Need at least two cards with a location on that day.";
    const base = findBase(trip, dayIndex);
    // Without a mode: how this day gets around by default (by scooter only once it is picked up).
    const mode = a.mode ?? defaultModeTo(trip, day.itemIds.at(-1) ?? "");
    const nodes = [...(base?.location ? [base] : []), ...located].map((i) => ({
      id: i.id,
      at: headsFor(i)!,
      leavesFrom: leavesElsewhere(i),
    }));
    const { minutes, estimated } = await travelMatrix(nodes, mode, routeMatrix, (from, to) =>
      manualLegMinutes(trip, from, to),
    );
    const input: OptInput = {
      stops: located.map((i, at) => ({
        id: i.id,
        durationMin: durationOf(i),
        // A stay's time is the earliest check-in, not an appointment to be on time for.
        fixedStart: i.type === "stay" ? undefined : parseHm(i.startTime ?? i.meeting?.time),
        periods: i.place?.openingPeriods,
        // The night's stay ends the day.
        last: i.type === "stay" && at === located.length - 1,
      })),
      matrix: minutes,
      hasStart: !!base?.location,
      dayStartMin: parseHm(day.startTime) ?? 540,
      weekday: trip.startDate ? dayDate(trip.startDate, dayIndex).getUTCDay() : undefined,
    };
    const current = located.map((_, i) => i);
    const best = bestOrder(input);
    const fmt = (order: number[]) => {
      const m = evaluate(input, order);
      return `${order.map((i) => `${located[i].title} [${located[i].id}]`).join(" → ")}\n  travel ${formatDuration(m.travelMin)}, ends ~${formatHm(m.endMin)}${m.lateMin ? `, ${Math.round(m.lateMin)} min late for fixed times` : ""}${m.closedCount ? `, ${m.closedCount} stop(s) outside opening hours` : ""}`;
    };
    const labels = [...(input.hasStart ? [`START ${base!.title}`] : []), ...located.map((i) => i.title)];
    const table = labels
      .map(
        (from, i) =>
          `${from}: ${labels
            .map((to, j) => (i === j || to.startsWith("START") ? null : `${to} ${Math.round(minutes[i][j])}m`))
            .filter(Boolean)
            .join(", ")}`,
      )
      .join("\n");
    const unlocated = items.filter((i) => !i.location);
    return [
      `Day ${a.day}, ${MODE_LABEL[mode]}${estimated ? " (straight-line estimates – no routing available)" : ""}; ferry, boat and flight legs you set keep their minutes. Day starts ${day.startTime}.`,
      `Current order:\n  ${fmt(current)}`,
      `Fastest order:\n  ${fmt(best)}`,
      `Travel minutes:\n${table}`,
      unlocated.length
        ? `Cards without location (keep them in reorder_day): ${unlocated.map((i) => `${i.title} [${i.id}]`).join(", ")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  }),
);

const entryKind = z.enum(["visa", "passport", "arrival_form", "health", "insurance", "driving", "customs", "other"]);

server.registerTool(
  "audit_trip",
  {
    title: "Check the whole plan",
    description:
      "Goes through the whole trip in one call and lists what to fix or check, most important first: notes that contradict the booking status (\"not booked yet\" on a confirmed card), bookings without their booking number, cards without a location, flights / ferries without an arrival place, travel times that are only straight-line estimates, prices without a currency, late arrivals and closed days, dive-safety and clock warnings, nights without a bed, entry rules missing or out of date. Each finding names its card and the tool call that fixes it. Changes nothing: go through it with the user.",
    inputSchema: { trip_id: tripId },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  tool(async ({ trip_id }) => {
    const trip = await loadTrip(trip_id);
    const findings = auditTrip(trip, computeTripTimeline(trip));
    if (!findings.length) return `${trip.name}: nothing to fix or check – the plan holds together.`;
    const icon: Record<AuditLevel, string> = { fix: "🔧", check: "🔎", info: "ℹ️" };
    const count = (l: AuditLevel) => findings.filter((f) => f.level === l).length;
    return [
      `# Check of ${trip.name}: ${count("fix")} to fix, ${count("check")} to check, ${count("info")} to know`,
      ...findings.map((f) => `- ${icon[f.level]} ${f.message}${f.fix ? `\n  → ${f.fix}` : ""}`),
    ].join("\n");
  }),
);

server.registerTool(
  "save_entry_check",
  {
    title: "Save entry requirements",
    description: `Saves what it takes to enter the countries on the trip's route – visas, passport rules, arrival forms and other formalities – after you researched them on the web. Replaces the previous check; formalities already ticked off stay ticked. How to research:\n${ENTRY_RESEARCH_GUIDE}`,
    inputSchema: {
      trip_id: tripId,
      passports: z
        .array(z.enum(COUNTRY_CODES as [string, ...string[]]))
        .min(1)
        .max(5)
        .optional()
        .describe("The passports it was checked for (ISO 3166-1 alpha-2); default: the trip's"),
      countries: z
        .array(
          z.object({
            code: z.string().describe("ISO 3166-1 alpha-2"),
            name: z.string().optional(),
            transit: z.boolean().optional().describe("Only changing planes / ships there"),
            from: isoDay.optional().describe("First day in the country"),
            to: isoDay.optional().describe("Last day in the country"),
            summary: z.string().max(200).describe("One line, e.g. 'No visa needed for up to 60 days'"),
            requirements: z
              .array(
                z.object({
                  kind: entryKind,
                  level: z.enum(["ok", "action", "warn", "info"]),
                  title: z.string().max(120),
                  details: z.string().max(600).optional().describe("How, where, cost, the window to do it in"),
                  due_by: isoDay.optional().describe("Last day to do it (level action)"),
                  url: z.string().url().optional().describe("Official page for it, on the site of one of the sources"),
                }),
              )
              .max(20),
            sources: z
              .array(z.object({ title: z.string(), url: z.string().url() }))
              .min(1)
              .max(10)
              .describe("The official pages you read for this country"),
          }),
        )
        .max(15)
        .describe("In route order, transit countries included"),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  tool(async (a) => {
    let summary = "";
    await updateTrip(a.trip_id, (t) => {
      const passports = a.passports ?? t.passports;
      if (!passports?.length) {
        throw new HttpError(400, "The trip has no passports yet – pass passports (ask the user which they travel on).");
      }
      const countries = normalizeCountries(a.countries);
      // A link has to be on one of the sites given as sources, so no stray agency page slips in.
      const linked = keepFoundLinks(countries, countries.flatMap((c) => c.sources.map((s) => s.url)));
      const links = (cs: typeof countries) => cs.flatMap((c) => c.requirements).filter((r) => r.url).length;
      const dropped = links(countries) - links(linked);
      const next: Trip = { ...t, passports };
      next.entry = carryOverDone(t.entry, {
        passports,
        routeKey: entryRouteKey(next),
        checkedAt: new Date().toISOString(),
        countries: linked,
      });
      const open = linked.flatMap((c) => c.requirements).filter((r) => r.level === "action").length;
      summary =
        `Saved entry rules for ${linked.map((c) => `${flag(c.code)} ${c.name}`).join(", ") || "no countries"} ` +
        `(passports: ${passports.join(", ")}); ${open} ${open === 1 ? "formality" : "formalities"} to do.` +
        (dropped ? ` Left out ${dropped} link(s) not on a source's site.` : "");
      return next;
    });
    return summary;
  }),
);

const contactShape = z.object({
  name: z.string().min(1).max(120),
  phone: z.string().regex(PHONE_NUMBER, "Use a phone number that can be dialled"),
  address: z.string().max(300).optional(),
  note: z.string().max(300).optional(),
});
const readPages = z.array(z.object({ title: z.string().max(200), url: z.string().url().regex(/^https?:/i, "Use a web address") })).min(1).max(10);

server.registerTool(
  "save_emergency",
  {
    title: "Save emergency card",
    description: `Saves what the phone's emergency card shows without internet. What is left out stays as it was. Never put medicines, allergies, illnesses or relatives here. How to fill it in:\n${EMERGENCY_RESEARCH_GUIDE}`,
    inputSchema: {
      trip_id: tripId,
      countries: z
        .array(
          z.object({
            code: z.enum(COUNTRY_CODES as [string, ...string[]]).describe("ISO 3166-1 alpha-2"),
            numbers: z
              .array(z.object({ kind: z.enum(EMERGENCY_KINDS), phone: z.string().regex(PHONE_NUMBER, "Use a phone number that can be dialled"), note: z.string().max(120).optional() }))
              .min(1)
              .max(10)
              .describe("One per kind; general = one number for everything"),
            embassies: z.array(contactShape).max(5).optional().describe("Of the travellers' passports, nearest first, with the emergency phone"),
            driver: z.object({ local: z.string().min(1).max(200), meaning: z.string().min(1).max(200) }).optional().describe("'Please take me to this address' in the local language, and its meaning in the user's"),
            sources: readPages.describe("The official pages you read these numbers on"),
          }),
        )
        .max(15)
        .optional(),
      diving: z
        .object({ hotline: contactShape.optional(), chamber: contactShape.optional(), sources: readPages })
        .optional(),
      insurance: z
        .array(
          z.object({
            traveller: z.string().max(40).optional().describe("A name from update_trip travellers; leave out when the trip names nobody"),
            insurer: z.string().max(120).optional(),
            policy: z.string().max(80).optional(),
            phone: z.string().regex(PHONE_NUMBER, "Use a phone number that can be dialled").optional().describe("The insurer's 24-hour line"),
          }),
        )
        .max(20)
        .optional()
        .describe("Only what the user or their documents say"),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  tool(async (a) => {
    if (!a.countries?.length && !a.diving && !a.insurance?.length) throw new HttpError(400, "Nothing to save: give countries, diving or insurance.");
    const checkedAt = new Date().toISOString();
    const trip = await updateTrip(a.trip_id, (t) => {
      const next: TripEmergency = { ...t.emergency };
      for (const { code, ...c } of a.countries ?? []) {
        const before = next.countries?.[code];
        next.countries = { ...next.countries, [code]: { ...c, code, embassies: c.embassies ?? before?.embassies, driver: c.driver ?? before?.driver, checkedAt } };
      }
      if (a.diving) {
        const { hotline, chamber, sources } = a.diving;
        next.diving = { hotline: hotline ?? next.diving?.hotline, chamber: chamber ?? next.diving?.chamber, sources, checkedAt };
      }
      for (const { traveller, ...i } of a.insurance ?? []) {
        if (!traveller && travellersOf(t).length) throw new HttpError(400, "Say whose insurance it is (traveller).");
        const id = traveller ? travellerId(t, traveller) : SOLO;
        next.insurance = { ...next.insurance, [id]: { ...next.insurance?.[id], ...i } };
      }
      return { ...t, emergency: next };
    });
    return ["Saved.", ...emergencyLines(trip)].join("\n").trim();
  }),
);

server.registerTool(
  "add_expense",
  {
    title: "Add expense",
    description:
      "Records money spent during the trip that no card holds (meals, taxis, tickets bought on the spot, souvenirs), e.g. from a receipt, a bank notification or what the user says. get_trip then shows what was spent against the plan. Never invent amounts.",
    inputSchema: {
      trip_id: tripId,
      amount: z.string().min(1).max(40).describe('As written, with its currency: "350 THB", "€12.50"'),
      kind: z.enum(EXPENSE_KINDS as [ExpenseKind, ...ExpenseKind[]]).default("other"),
      day: z.number().int().min(0).optional().describe("The day it was spent on (1 = first day); 0 or none = the trip as a whole"),
      note: z.string().max(120).optional().describe("What it was, e.g. 'Dinner at Louisvanich'"),
      paid_by: z.string().max(40).optional().describe("The traveller who paid (a name from update_trip travellers)"),
      shared_by: z.array(z.string().max(40)).max(20).optional().describe("The travellers it was for; leave out for everybody"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  tool(async (a) => {
    const money = parsePrice(a.amount);
    if (!money || (!money.currency && money.amount !== 0)) {
      throw new HttpError(400, `Write the amount with its currency, e.g. "350 THB" (got "${a.amount}").`);
    }
    const id = ops.newId();
    const trip = await updateTrip(a.trip_id, (t) => {
      const dayId = a.day ? t.days[a.day - 1]?.id : undefined;
      if (a.day && !dayId) throw new HttpError(400, `Day ${a.day} does not exist (trip has ${t.days.length} days).`);
      const expense: Expense = {
        id,
        dayId,
        amount: a.amount.trim(),
        kind: a.kind,
        note: a.note?.trim() || undefined,
        createdAt: new Date().toISOString(),
        ...(a.paid_by && { paidBy: travellerId(t, a.paid_by) }),
        ...(a.shared_by?.length && { sharedBy: a.shared_by.map((name) => travellerId(t, name)) }),
      };
      return { ...t, expenses: { ...t.expenses, [id]: expense } };
    });
    const { spending } = await moneyOf(trip);
    return `Added expense [${id}]. Spent so far: ${formatMoney(spending.spent, spending.currency)} of ${formatMoney(spending.planned, spending.currency)} planned.`;
  }),
);

server.registerTool(
  "remove_expense",
  {
    title: "Remove expense",
    description: "Deletes an expense listed by get_trip ([expense id]).",
    inputSchema: { trip_id: tripId, expense_id: z.string() },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  tool(async (a) => {
    await updateTrip(a.trip_id, (t) => {
      if (!t.expenses?.[a.expense_id]) throw new HttpError(404, `No expense ${a.expense_id}.`);
      const { [a.expense_id]: _removed, ...rest } = t.expenses;
      return { ...t, expenses: rest };
    });
    return `Removed expense ${a.expense_id}.`;
  }),
);

server.registerTool(
  "write_journal",
  {
    title: "Write in the trip journal",
    description:
      "Adds to the journal's note on how a day went, or replaces it (get_trip lists the notes under Journal). Write what the user tells you, in their words and language; never invent what happened. Photos are added in the app.",
    inputSchema: {
      trip_id: tripId,
      day: z.number().int().min(1),
      note: z.string().max(5000).describe("Empty with replace removes the note"),
      replace: z.boolean().default(false).describe("Replace the day's note instead of adding a paragraph"),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  tool(async (a) => {
    await updateTrip(a.trip_id, (t) => {
      const day = t.days[a.day - 1];
      if (!day) throw new HttpError(404, `The trip has no day ${a.day}.`);
      const before = a.replace ? "" : (t.journal?.[day.id]?.note ?? "");
      return { ...t, journal: withJournalNote(t, day.id, [before, a.note.trim()].filter(Boolean).join("\n\n")) };
    });
    return `Journal of day ${a.day} saved.`;
  }),
);

const packFields = {
  weight_kg: z.number().min(0).max(200).optional().describe("What it weighs; 0 clears it. Ask, never guess"),
  cabin: z.boolean().optional().describe("Goes in the cabin bag"),
  whose: z.string().max(40).optional().describe('The traveller whose bag it is in; "" clears it'),
};

server.registerTool(
  "update_packing",
  {
    title: "Update packing list",
    description:
      "Adds things to the trip's packing list, ticks them off or removes them; get_trip lists them with their ids. Suggest what the plan, the climate and the entry rules call for, and add what the user agrees to.",
    inputSchema: {
      trip_id: tripId,
      add: z
        .array(z.object({ label: z.string().trim().min(1).max(120), group: z.enum(PACK_GROUPS as [PackGroup, ...PackGroup[]]).default("other"), ...packFields }))
        .max(60)
        .optional(),
      set: z
        .array(z.object({ id: z.string(), ...packFields }))
        .max(100)
        .optional()
        .describe("The weight, bag or owner of things already on the list"),
      tick: z.array(z.string()).optional().describe("Ids of things packed"),
      untick: z.array(z.string()).optional(),
      remove: z.array(z.string()).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  tool(async (a) => {
    const trip = await updateTrip(a.trip_id, (t) => {
      const packing = { ...t.packing };
      const details = (f: { weight_kg?: number; cabin?: boolean; whose?: string }): Partial<PackItem> => ({
        ...(f.weight_kg !== undefined && { weightG: Math.round(f.weight_kg * 1000) || undefined }),
        ...(f.cabin !== undefined && { cabin: f.cabin || undefined }),
        ...(f.whose !== undefined && { who: f.whose ? travellerId(t, f.whose) : undefined }),
      });
      for (const id of [...(a.tick ?? []), ...(a.untick ?? []), ...(a.remove ?? []), ...(a.set ?? []).map((s) => s.id)]) {
        if (!packing[id]) throw new HttpError(404, `Nothing with id ${id} on the packing list.`);
      }
      for (const id of a.tick ?? []) packing[id] = { ...packing[id], done: true };
      for (const id of a.untick ?? []) packing[id] = { ...packing[id], done: false };
      for (const id of a.remove ?? []) {
        if (packing[id].diveDeck) throw new HttpError(400, `"${packing[id].label}" comes from the gear set in DiveDeck: take it off the set there.`);
        delete packing[id];
      }
      for (const s of a.set ?? []) if (packing[s.id]) packing[s.id] = { ...packing[s.id], ...details(s) };
      for (const { label, group, ...more } of a.add ?? []) {
        const id = ops.newId();
        packing[id] = { id, label, group, ...details(more) };
      }
      return { ...t, packing };
    });
    const { done, total } = packingProgress(trip);
    return [`Packing list: ${done} of ${total} packed.`, ...bagLines(trip)].join("\n");
  }),
);

server.registerTool(
  "trip_summary",
  {
    title: "Trip summary",
    description:
      "The trip in numbers: days and nights, places, dives, flights / ferries / trains, kilometres by way of travel, countries, the highest point, and what it cost against the plan. Good for a recap after the trip.",
    inputSchema: { trip_id: tripId },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  tool(async ({ trip_id }) => {
    const trip = await loadTrip(trip_id);
    const s = tripSummary(trip, computeTripTimeline(trip));
    const { spending } = await moneyOf(trip);
    const m = (n: number) => formatMoney(n, spending.currency);
    const km = Object.entries(s.km)
      .filter(([, n]) => n > 0)
      .map(([way, n]) => `${way} ${n} km`)
      .join(", ");
    return [
      `# ${trip.name} in numbers`,
      `${s.days} days, ${s.nights} nights in ${s.stays} stays · ${s.places} places, meals and activities`,
      s.dives ? `${s.dives} dives on ${s.diveDays} days` : "",
      s.logged ? `Logged: ${s.logged.dives} dives, ${s.logged.minutes} min under water, deepest ${s.logged.deepestM} m${s.logged.life.length ? `; seen: ${s.logged.life.join(", ")}` : ""}` : "",
      `${s.flights} flights, ${s.ferries} ferries / boats, ${s.trains} trains`,
      km ? `Distance: ${km}${s.estimated ? " (partly estimated)" : ""}` : "",
      s.countries.length ? `Countries: ${s.countries.join(", ")}` : "",
      s.highest ? `Highest point: ${s.highest.m} m (${s.highest.title})` : "",
      spending.planned || spending.spent ? `Money: spent ${m(spending.spent)} of ${m(spending.planned)} planned (expenses ${m(spending.expenses)})` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }),
);

server.registerTool(
  "climate",
  {
    title: "Climate by month",
    description:
      "The typical weather month by month in each region of the trip (its places grouped within ~150 km): average daily high / low and rainy days, from the last ten years of observations (Open-Meteo). Use it to suggest when to go for an early plan with open dates, or what to expect on a dated trip (its months are marked).",
    inputSchema: { trip_id: tripId },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  tool(async ({ trip_id }) => {
    const trip = await loadTrip(trip_id);
    const regions = regionsOf(trip);
    if (!regions.length) return "No located places yet – add places (place_query) to see their climate.";
    const climates = await Promise.all(regions.map((r) => climateAt(r.center)));
    const months = new Set(tripMonths(trip));
    const name = (m: number) => new Date(Date.UTC(2001, m - 1, 1)).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
    const lines = [
      trip.startDate ? `Trip months marked with ◀.` : `Dates open${trip.timing ? ` (roughly: ${trip.timing})` : ""}.`,
      "Average daily high/low °C, days with ≥1 mm rain, rain per month (last 10 years, Open-Meteo).",
    ];
    const labels = regionLabels(trip, regions);
    regions.forEach((r, i) => {
      lines.push("", `## ${labels[i]} (${r.center.lat}, ${r.center.lng})`);
      for (const c of climates[i]) lines.push(`${name(c.month)}: ${climateLine(c)}${months.has(c.month) ? " ◀" : ""}`);
    });
    return lines.join("\n");
  }),
);

server.registerTool(
  "save_dive_prep",
  {
    title: "Save dive preparation",
    description:
      "Shows on a dive card how ready the diver is, as prepared by the coach of DiveDeck from the diver's dive log: ready, or check (something to sort out first: the mix, a refresher, a depth not dived yet), a one-line summary and the link to the full preparation. status none removes it.",
    inputSchema: {
      trip_id: tripId,
      item_id: z.string().describe("The dive card's id."),
      status: z.enum(["ready", "check", "none"]),
      summary: z.string().max(300).optional().describe("One or two sentences; needed unless status is none."),
      url: z.string().url().max(500).optional().describe("The preparation in DiveDeck, e.g. http://localhost:3001/trips/<trip id>#card-<item id>."),
      details: z
        .string()
        .max(3000)
        .optional()
        .describe(
          "The preparation itself as plain text, a few short lines or '- ' bullets: limits (depth, time, gas reserve), the gas plan, what to ask the dive centre, what to practise. The phone shows it offline during the trip, where a localhost link opens nothing. Leave out to keep the saved text; '' clears it.",
        ),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  tool(async (a) => {
    if (a.url && !divePrepUrl({ url: a.url })) throw new HttpError(400, "The link must be an http(s) address.");
    if (a.status !== "none" && !a.summary?.trim()) throw new HttpError(400, "Give a short summary of the preparation.");
    let title = "";
    await updateTrip(a.trip_id, (t) => {
      const item = requireItem(t, a.item_id);
      if (item.type !== "dive" || !item.dive) throw new HttpError(400, `"${item.title}" is not a dive card.`);
      title = item.title;
      const details = a.details === undefined ? item.dive.prep?.details : a.details.trim() || undefined;
      const prep =
        a.status === "none"
          ? undefined
          : { status: a.status, summary: a.summary!.trim(), url: a.url, details, updatedAt: new Date().toISOString(), basis: prepBasis(t, item) };
      const prepRemovedAt = prep ? undefined : new Date().toISOString();
      return { ...t, items: { ...t.items, [item.id]: { ...item, dive: { ...item.dive, prep, prepRemovedAt } } } };
    });
    return a.status === "none" ? `Removed the preparation from "${title}".` : `"${title}": ${DIVE_PREP_LABEL[a.status].toLowerCase()}.`;
  }),
);

server.registerTool(
  "save_dive_log",
  {
    title: "Save dives as they went",
    description:
      "Puts the dives as they really went on a dive card: depth and time of each, from DiveDeck's log (get_trip_plans, list_dives) or from what the diver says. Never invent them. Replaces the card's dives; [] clears them. No-fly time then counts from the end of the last one.",
    inputSchema: {
      trip_id: tripId,
      item_id: z.string().describe("The dive card's id."),
      dives: z
        .array(
          z.object({
            max_depth_m: z.number().positive().max(350),
            duration_min: z.number().positive().max(1440),
            start: hhmm.optional().describe("HH:MM it went down, local time"),
            site: z.string().max(120).optional(),
            deco: z.boolean().optional().describe("With decompression stops: then 24 h before flying"),
            divedeck_id: z.string().max(100).optional().describe("The dive's id in DiveDeck, when it is from there"),
            profile: z
              .array(z.tuple([z.number().min(0), z.number().min(0)]))
              .max(2000)
              .optional()
              .describe("[minutes from the start, metres deep] points; thinned out when saved"),
          }),
        )
        .max(10),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  tool(async (a) => {
    let title = "";
    const { effects } = await changePlan(a.trip_id, (t) => {
      const item = requireItem(t, a.item_id);
      if (item.type !== "dive" || !item.dive) throw new HttpError(400, `"${item.title}" is not a dive card.`);
      title = item.title;
      const log: DiveLogEntry[] = a.dives.map((d) => ({
        ...(d.divedeck_id ? { id: d.divedeck_id } : {}),
        ...(d.start ? { start: d.start.padStart(5, "0") } : {}),
        ...(d.site?.trim() ? { site: d.site.trim() } : {}),
        maxDepthM: d.max_depth_m,
        durationMin: Math.round(d.duration_min),
        ...(d.deco ? { deco: true } : {}),
        ...(d.profile?.length ? { profile: thinProfile(d.profile) } : {}),
      }));
      return { ...t, items: { ...t.items, [item.id]: { ...item, dive: { ...item.dive, log: log.length ? log : undefined } } } };
    });
    return `"${title}": ${a.dives.length ? `${a.dives.length} dive(s) saved` : "dives cleared"}.${effects}`;
  }),
);

server.registerTool(
  "update_tasks",
  {
    title: "Update own to-dos",
    description:
      "Adds things to do before the trip that no card or entry rule covers (buy a SIM card, dentist, power of attorney), with a last day when there is one; ticks them off, changes or removes them. They show under To sort out, in the countdown and as phone reminders. A booking to make belongs on its card (booking.status, book_by), a visa in save_entry_check.",
    inputSchema: {
      trip_id: tripId,
      add: z.array(z.object({ title: z.string().trim().min(1).max(200), due: isoDay.optional() })).max(40).optional(),
      change: z
        .array(z.object({ id: z.string(), title: z.string().trim().min(1).max(200).optional(), due: isoDayOrEmpty.optional().describe('"" clears it') }))
        .max(40)
        .optional(),
      tick: z.array(z.string()).optional().describe("Ids of things done"),
      untick: z.array(z.string()).optional(),
      remove: z.array(z.string()).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  tool(async (a) => {
    const trip = await updateTrip(a.trip_id, (t) => {
      const tasks = { ...t.tasks };
      for (const id of [...(a.tick ?? []), ...(a.untick ?? []), ...(a.remove ?? []), ...(a.change ?? []).map((c) => c.id)]) {
        if (!tasks[id] || tasks[id].step) throw new HttpError(404, `No own to-do with id ${id}.`);
      }
      for (const c of a.change ?? []) tasks[c.id] = { ...tasks[c.id], ...(c.title ? { title: c.title } : {}), ...(c.due !== undefined ? { due: c.due || undefined } : {}) };
      for (const id of a.tick ?? []) tasks[id] = { ...tasks[id], done: true };
      for (const id of a.untick ?? []) tasks[id] = { ...tasks[id], done: false };
      for (const id of a.remove ?? []) delete tasks[id];
      for (const { title, due } of a.add ?? []) {
        const id = ops.newId();
        tasks[id] = { id, title, createdAt: new Date().toISOString(), ...(due ? { due } : {}) };
      }
      return { ...t, tasks };
    });
    const lines = ownTasks(trip).map(taskLine);
    return lines.length ? `Own to-dos:\n${lines.join("\n")}` : "No own to-dos.";
  }),
);

server.registerTool(
  "set_entry_done",
  {
    title: "Tick off a formality",
    description: "Marks an entry formality listed by get_trip ([TH 2] = country TH, formality 2) as done, or as not done again.",
    inputSchema: {
      trip_id: tripId,
      country: z.string().describe("ISO code, e.g. TH"),
      number: z.number().int().min(1),
      done: z.boolean().default(true),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  tool(async (a) => {
    let title = "";
    await updateTrip(a.trip_id, (t) => {
      const code = a.country.toUpperCase();
      const r = t.entry?.countries.find((c) => c.code === code)?.requirements[a.number - 1];
      if (!t.entry || !r) throw new HttpError(404, `No formality ${code} ${a.number} in this trip's entry check.`);
      title = r.title;
      return { ...t, entry: setRequirementDone(t.entry, code, a.number - 1, a.done) };
    });
    return `${a.done ? "Done" : "Not done"}: ${title}.`;
  }),
);

server.registerPrompt(
  "entry-requirements",
  {
    title: "Check entry requirements",
    description: "Research visas, passport rules and arrival forms for a trip's route and save them on the board",
    argsSchema: { trip: z.string().describe("Trip name or id") },
  },
  ({ trip }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: `Check the entry requirements for my trip "${trip}" in TripDeck. Get the trip; if its passports are not set, ask me which passports I travel on. Search the web for the current official rules for every country on the route, transit countries included, and save them with save_entry_check. Then summarise what I have to do and by when, and anything the sources disagreed on.`,
        },
      },
    ],
  }),
);

server.registerPrompt(
  "import-bookings",
  {
    title: "Import bookings from e-mail",
    description: "Find booking confirmations in your mail and add them to a trip",
    argsSchema: { trip: z.string().describe("Trip name or id") },
  },
  ({ trip }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: `Find my booking confirmations for the trip "${trip}" in my e-mail (Booking.com, GetYourGuide, Viator, Airbnb, airlines, ferries, car rental, dive centres). Use the TripDeck tools: get the trip, then add one card per booking on the right day with provider, reference, times, price and a place_query for the location. Skip bookings that are already on the board. Summarise what you added and anything you were unsure about.`,
        },
      },
    ],
  }),
);

server.registerPrompt(
  "plan-day",
  {
    title: "Plan a day",
    description: "Suggest what to see around a day's stops and put the day in a good order",
    argsSchema: { trip: z.string().describe("Trip name or id"), day: z.string().describe("Day number") },
  },
  ({ trip, day }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: `Look at day ${day} of my trip "${trip}" in TripDeck. Suggest 3–5 worthwhile places nearby that fit my interests and the rest of the day (use nearby_places / search_places), ask me which ones to add, then optimise the order with optimize_day and apply it with reorder_day. Mention any timing or dive-safety warnings.`,
        },
      },
    ],
  }),
);

async function main() {
  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  console.error("TripDeck MCP server failed:", err);
  process.exit(1);
});
