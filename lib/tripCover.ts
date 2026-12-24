import type { TripCover } from "./types";

/**
 * A trip's picture on the trip list: the logo – its deck of cards, pin and sea – in a scene of the trip's
 * region. Claude draws the scene through MCP (set_cover); the logo's parts are always these.
 */

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const TAGS = new Set(["g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);
const COLOURS = new Set(["fill", "stroke"]);
const ATTRIBUTES = new Set(
  "d x y x1 y1 x2 y2 cx cy r rx ry width height points transform opacity fill-opacity stroke-opacity fill-rule stroke-width stroke-linecap stroke-linejoin".split(" "),
);
/** Enough for a dozen or two of shapes; the picture is stored in the trip and shown at 48 pixels. */
export const MAX_DRAWING = 5000;

/** Why a drawing cannot be used, for Claude to correct it; undefined when it is fine. */
export function drawingProblem(svg: string): string | undefined {
  if (svg.length > MAX_DRAWING) return `it is longer than ${MAX_DRAWING} characters`;
  const open: string[] = [];
  const tag = /\s*<(\/?)([a-z]+)((?:\s+[a-z][a-z\d-]*="[^"<>&]*")*)\s*(\/?)>\s*/gy;
  let at = 0;
  while (at < svg.length) {
    tag.lastIndex = at;
    const m = tag.exec(svg);
    if (!m) return `it is not plain SVG shapes at "${svg.slice(at, at + 40)}"`;
    at = tag.lastIndex;
    const [, closing, name, attributes, selfClosing] = m;
    if (!TAGS.has(name)) return `<${name}> is not allowed`;
    if (closing) {
      if (attributes || selfClosing || open.pop() !== name) return `</${name}> closes nothing`;
      continue;
    }
    const seen = new Set<string>();
    for (const [, key, value] of attributes.matchAll(/([a-z][a-z\d-]*)="([^"]*)"/g)) {
      if (seen.has(key)) return `${key} is there twice on one <${name}>`;
      seen.add(key);
      if (COLOURS.has(key) ? value !== "none" && !HEX.test(value) : !ATTRIBUTES.has(key) || !/^[\w\s.,()+-]*$/.test(value)) {
        return `${key}="${value}" is not allowed`;
      }
    }
    if (!selfClosing) open.push(name);
  }
  return open.length ? `<${open.at(-1)}> is not closed` : undefined;
}

/** The same for the whole cover, which may also come from a file. */
export function coverProblem(cover: TripCover): string | undefined {
  if (!Array.isArray(cover.sky) || cover.sky.length !== 3 || !cover.sky.every((c) => typeof c === "string" && HEX.test(c))) {
    return "sky: three colours such as #fb923c are needed";
  }
  for (const layer of ["back", "front"] as const) {
    const problem = typeof cover[layer] === "string" ? drawingProblem(cover[layer]) : "it is missing";
    if (problem) return `${layer}: ${problem}`;
  }
  return undefined;
}

/** The picture as an SVG document. Later layers cover earlier ones. */
export function coverSvg({ sky, back, front }: TripCover): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset=".6" stop-color="${sky[1]}"/><stop offset="1" stop-color="${sky[2]}"/></linearGradient><clipPath id="tile"><rect width="48" height="48" rx="12"/></clipPath></defs><g clip-path="url(#tile)"><rect width="48" height="48" fill="url(#sky)"/><g>${back}</g><path d="M0 36c6-2 11-2 17 0s11 2 17 0 10-2 14-1V48H0z" fill="#0e7490"/><g transform="translate(10 3) scale(.8)"><rect x="14" y="9" width="20" height="26" rx="4" fill="#fff" opacity=".6" transform="rotate(-8 24 22)"/><g transform="rotate(6 26 21)"><rect x="16" y="8" width="20" height="26" rx="4" fill="#fff"/><path d="M30 22c0 0-4-4-4-7a4 4 0 0 1 8 0c0 3-4 7-4 7z" fill="#f97316"/><circle cx="30" cy="15" r="1.500" fill="#fff"/></g></g><path d="M0 41c6-2 11-2 17 0s11 2 17 0 10-2 14-1V48H0z" fill="#155e75"/><g>${front}</g></g></svg>`;
}

/** The picture for an <img>, where nothing in it can run or load; the logo for a trip without a usable one. */
export function coverSrc(cover?: TripCover): string {
  if (!cover || coverProblem(cover)) return "./trip-thumb.svg";
  return `data:image/svg+xml,${encodeURIComponent(coverSvg(cover))}`;
}
