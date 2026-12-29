import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ON_DARK, onDark, themed } from "./colors";
import { DAY_COLORS, PERSON_COLORS } from "./mapLayers";

/** The palette's tokens as [light, dark]. */
const tokens = Object.fromEntries(
  [...readFileSync("app/palette.css", "utf8").matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\)/g)].map((m) => [m[1], [m[2], m[3]]]),
);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("palette", () => {
  it.each([
    ["text", "bg"],
    ["muted", "bg"],
    ["muted", "surface"],
    ["muted", "surface-2"],
    ["muted", "accent-soft"],
    ["muted", "sun-soft"],
    ["accent", "surface"],
    ["accent", "accent-soft"],
    ["accent-text", "accent"],
    ["warn", "surface"],
    ["warn", "warn-soft"],
    ["surface", "warn"],
    ["danger", "surface"],
    ["info", "info-soft"],
    ["ai", "ai-soft"],
    ["sun-text", "sun-soft"],
    ["sun-text", "sun-line"],
    ...[0, 1, 2, 3].flatMap((n) => [
      [`person-${n}`, `person-${n}-soft`],
      ["text", `person-${n}-soft`],
      ["muted", `person-${n}-soft`],
    ]),
  ])("%s is readable on %s in both themes", (text, on) => {
    for (const theme of [0, 1]) expect(contrast(tokens[text][theme], tokens[on][theme])).toBeGreaterThanOrEqual(4.5);
  });
});

describe("colours on dark", () => {
  it("has a dark variant for every day, all of them clear of the dark surface", () => {
    for (const c of DAY_COLORS) expect(ON_DARK[c]).toBeDefined();
    PERSON_COLORS.forEach((c, n) => expect([c, ON_DARK[c]]).toEqual(tokens[`person-${n}`]));
    for (const c of Object.values(ON_DARK)) expect(contrast(c, tokens.surface[1])).toBeGreaterThanOrEqual(4.5);
  });

  it("leaves other colours alone", () => {
    expect(onDark("#00ff00")).toBe("#00ff00");
    expect(themed("#1d4ed8")).toBe("light-dark(#1d4ed8, #7ea6ff)");
  });
});
