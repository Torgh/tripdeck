import type { DiveDetails, DiveLogEntry } from "./types";
import { parseHm } from "./time";

/** Enough points for the shape of a dive on a card. */
export const PROFILE_POINTS = 40;

/** A dive computer's profile cut down to a few dozen points, the deepest one always among them. */
export function thinProfile(points: [number, number][], max = PROFILE_POINTS): [number, number][] {
  const round = ([min, m]: [number, number]): [number, number] => [Math.round(min * 10) / 10, Math.round(m * 10) / 10];
  if (points.length <= max) return points.map(round);
  const deepest = points.reduce((best, p, i) => (p[1] > points[best][1] ? i : best), 0);
  const picked = new Set([deepest]);
  for (let i = 0; i < max - 1; i++) picked.add(Math.round((i * (points.length - 1)) / (max - 2)));
  return [...picked].filter((i) => i < points.length).sort((a, b) => a - b).map((i) => round(points[i]));
}

/** The dives in the order they were made; ones without a time last. */
export const sortedLog = (log: DiveLogEntry[] | undefined): DiveLogEntry[] =>
  [...(log ?? [])].sort((a, b) => (a.start ?? "~").localeCompare(b.start ?? "~"));

/** When the last dive really ended, minutes from the card's midnight: typed in, else from the log. */
export function actualEnd(dive: Pick<DiveDetails, "endedAt" | "log"> | undefined): number | undefined {
  const typed = parseHm(dive?.endedAt);
  if (typed !== undefined) return typed;
  const ends = (dive?.log ?? []).flatMap((d) => {
    const start = parseHm(d.start);
    return start === undefined ? [] : [start + d.durationMin];
  });
  return ends.length ? Math.max(...ends) : undefined;
}

/** The profile as an SVG line in a `w` × `h` box, the surface at the top. */
export function profilePath(profile: [number, number][], w: number, h: number): string {
  const length = Math.max(...profile.map(([min]) => min), 1);
  const depth = Math.max(...profile.map(([, m]) => m), 1);
  return profile.map(([min, m], i) => `${i ? "L" : "M"}${((min / length) * w).toFixed(1)} ${((m / depth) * h).toFixed(1)}`).join("");
}
