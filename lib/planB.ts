import { computeDiveWarnings } from "./diveSafety";
import { forecastAlert, type DayForecast, type ForecastAlert } from "./forecast";
import { haversineM } from "./geo";
import { dayPoints, ideasNear, LOGISTICS, NEAR_KM, type IdeaNearby } from "./ideaFit";
import { computeTripTimeline, type DayTimeline } from "./timeline";
import { IDEAS, type ContainerId, type Item, type Trip } from "./types";

/** How far from the bad day another one is still worth swapping with. */
const WITHIN_DAYS = 4;
const MAX_IDEAS = 3;
/** Google's place types (and the ones OpenStreetMap is mapped to) that are under a roof. */
const INDOOR = /museum|gallery|aquarium|shopping|mall|market_hall|cinema|movie|theater|theatre|spa|sauna|wellness|library|bowling|church|cathedral|mosque|temple_interior|cooking/;

export interface PlanB {
  /** A day nearby with better weather to change places with. */
  swap?: { dayIndex: number; forecast: DayForecast };
  /** Ideas close to where the day is spent that the weather does not spoil. */
  ideas: IdeaNearby[];
  /** What the weather spoils is booked: only the operator can move it. */
  booked: boolean;
}

/** Something bought or agreed with somebody: moving it takes more than dragging a card. */
export function isBooked(item: Item): boolean {
  const b = item.booking;
  if (!b) return false;
  if (b.status === "todo") return false;
  return !!(b.status || b.reference?.trim() || b.provider?.trim() || b.price?.trim() || b.paid || b.partOf);
}

const isIndoor = (item: Item) =>
  item.type === "food" || [item.place?.primaryType, ...(item.place?.types ?? [])].some((type) => !!type && INDOOR.test(type));

/** Whether this weather leaves the card alone. */
function survives(item: Item, alert: ForecastAlert): boolean {
  return alert === "sea" ? item.type !== "dive" : isIndoor(item);
}

const cardsOf = (trip: Trip, dayIndex: number) => trip.days[dayIndex].itemIds.map((id) => trip.items[id]).filter((i): i is Item => !!i);
/** What one does that day, without where one sleeps and how one gets around. */
const doing = (trip: Trip, dayIndex: number) => cardsOf(trip, dayIndex).filter((i) => !LOGISTICS.has(i.type));

/** No-fly and altitude warnings on the plan: a swap must not bring a dive closer to a flight. */
const divingWarnings = (trip: Trip) => [...computeDiveWarnings(trip, computeTripTimeline(trip)).values()].flat().length;

const withSwap = (trip: Trip, a: number, b: number): Trip => {
  const next = swappedDays(trip, a, b);
  return { ...trip, days: trip.days.map((d) => ({ ...d, itemIds: next[d.id] })) };
};

/**
 * What to do instead on a day the forecast spoils: change places with a day nearby that is dry (nothing
 * booked on either, spent in the same area), or an idea from the list. `from`: the first day not over.
 */
export function planB(trip: Trip, timelines: DayTimeline[], dayIndex: number, forecasts: Map<string, DayForecast>, from = 0): PlanB | undefined {
  const bad = forecasts.get(trip.days[dayIndex]?.id);
  const alert = bad && forecastAlert(cardsOf(trip, dayIndex), bad);
  if (!alert) return undefined;
  const mine = doing(trip, dayIndex);
  const spoiled = mine.filter((i) => !survives(i, alert));
  const booked = spoiled.some(isBooked);
  const here = dayPoints(trip, timelines[dayIndex]);

  let swap: PlanB["swap"];
  let before: number | undefined;
  const warned = () => (before ??= divingWarnings(trip));
  if (spoiled.length && !mine.some(isBooked)) {
    const days = trip.days.map((_, i) => i).filter((i) => i >= from && i !== dayIndex && Math.abs(i - dayIndex) <= WITHIN_DAYS);
    days.sort((a, b) => Math.abs(a - dayIndex) - Math.abs(b - dayIndex) || a - b);
    for (const other of days) {
      const forecast = forecasts.get(trip.days[other].id);
      const theirs = doing(trip, other);
      if (!forecast || theirs.some(isBooked) || forecastAlert(mine, forecast)) continue;
      // What comes here has to stand the weather, and the two days must be in the same area.
      if (!theirs.every((i) => survives(i, alert))) continue;
      const there = dayPoints(trip, timelines[other]);
      if (!here.some((p) => there.some((q) => haversineM(p, q) / 1000 <= NEAR_KM))) continue;
      if (divingWarnings(withSwap(trip, dayIndex, other)) > warned()) continue;
      swap = { dayIndex: other, forecast };
      break;
    }
  }
  const ideas = ideasNear(trip, here).filter((n) => survives(n.item, alert)).slice(0, MAX_IDEAS);
  return { swap, ideas, booked };
}

/** The cards of both days changed places; where one sleeps, drives and flies stays put. */
export function swappedDays(trip: Trip, a: number, b: number): Record<ContainerId, string[]> {
  const stays = (id: string) => !trip.items[id] || LOGISTICS.has(trip.items[id].type);
  const swapInto = (day: string[], coming: string[]) => {
    const out: string[] = [];
    let placed = false;
    for (const id of day) {
      if (stays(id)) out.push(id);
      else if (!placed) {
        out.push(...coming);
        placed = true;
      }
    }
    if (placed) return out;
    // A day with nothing to do yet: before the evening's stay, after whatever brings you there.
    const at = out.findLastIndex((id) => trip.items[id]?.type !== "stay") + 1;
    return [...out.slice(0, at), ...coming, ...out.slice(at)];
  };
  const [A, B] = [trip.days[a], trip.days[b]];
  const moving = (day: string[]) => day.filter((id) => !stays(id));
  return {
    ...Object.fromEntries([[IDEAS, trip.ideas], ...trip.days.map((d) => [d.id, d.itemIds])]),
    [A.id]: swapInto(A.itemIds, moving(B.itemIds)),
    [B.id]: swapInto(B.itemIds, moving(A.itemIds)),
  };
}
