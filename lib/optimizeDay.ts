import { bestOrder, evaluate, travelMatrix, type OptInput, type OptMetrics } from "./optimize";
import { dayDate, parseHm } from "./time";
import { legKey, type LatLng, type OpeningPeriod, type RoutableMode, type TravelMode } from "./types";

/** One day to put in order, as the optimiser dialog sends it. */
export interface DayInput {
  /** Missing while the trip's dates are open. */
  date?: string;
  dayStartTime: string;
  mode: TravelMode;
  base?: LatLng & { id?: string };
  items: (LatLng & {
    id: string;
    durationMin: number;
    fixedStart?: string;
    openingPeriods?: OpeningPeriod[];
    /** Where you set off from afterwards (a flight's arrival airport). */
    leavesFrom?: LatLng;
    /** Where the day ends: nothing goes after it. */
    last?: boolean;
  })[];
  /** Ferry, boat and flight legs the user entered, keyed "fromId>toId". */
  manualLegs?: Record<string, number>;
}

export interface DayAnswer {
  order: string[];
  baselineOrder: string[];
  reasoning: string;
  tips: string[];
  metrics: Record<"current" | "baseline" | "proposed", OptMetrics>;
  estimated: boolean;
}

/** The day's travel times and the order that wastes the least time: what both the server and the phone start from. */
export async function prepareDay(
  input: DayInput,
  route: (points: LatLng[], mode: RoutableMode) => Promise<(number | null)[][]>,
) {
  const nodes = [
    ...(input.base ? [{ id: input.base.id ?? "START", at: input.base }] : []),
    ...input.items.map((it) => ({ id: it.id, at: it, leavesFrom: it.leavesFrom })),
  ];
  // Without a route service the matrix falls back to straight-line estimates.
  const { minutes, estimated } = await travelMatrix(nodes, input.mode, route, (from, to) => input.manualLegs?.[legKey(from, to)]);
  const optInput: OptInput = {
    stops: input.items.map((it) => ({
      id: it.id,
      durationMin: it.durationMin,
      fixedStart: parseHm(it.fixedStart),
      periods: it.openingPeriods,
      last: it.last,
    })),
    matrix: minutes,
    hasStart: !!input.base,
    dayStartMin: parseHm(input.dayStartTime) ?? 540,
    weekday: input.date ? dayDate(input.date, 0).getUTCDay() : undefined,
  };
  const currentIdx = input.items.map((_, i) => i);
  const baselineIdx = bestOrder(optInput);
  const toIds = (order: number[]) => order.map((i) => input.items[i].id);

  /** The answer for a proposed order (the fastest one, unless Claude found a better). */
  const answer = (proposedIdx: number[], reasoning: string, tips: string[] = []): DayAnswer => ({
    order: toIds(proposedIdx),
    baselineOrder: toIds(baselineIdx),
    reasoning,
    tips,
    metrics: {
      current: evaluate(optInput, currentIdx),
      baseline: evaluate(optInput, baselineIdx),
      proposed: evaluate(optInput, proposedIdx),
    },
    estimated,
  });
  return { minutes, estimated, optInput, currentIdx, baselineIdx, toIds, answer };
}
