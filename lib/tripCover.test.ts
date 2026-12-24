import { describe, expect, it } from "vitest";
import { coverProblem, coverSrc, drawingProblem, MAX_DRAWING } from "./tripCover";
import type { TripCover } from "./types";

const cover: TripCover = {
  sky: ["#fbbf24", "#f97316", "#be185d"],
  back: '<g transform="translate(1 -2) scale(.8)"><path d="M10 4l.9 12z" fill="#fcd34d"/></g>',
  front: "",
};

describe("trip cover", () => {
  it("puts the scene around the logo", () => {
    const src = coverSrc(cover);
    expect(src).toMatch(/^data:image\/svg\+xml,/);
    const svg = decodeURIComponent(src);
    expect(svg).toContain(cover.back);
    expect(svg).toContain('stop-color="#be185d"');
  });

  it("shows the logo without a cover, or with one that cannot be drawn", () => {
    expect(coverSrc()).toBe("./trip-thumb.svg");
    expect(coverSrc({ ...cover, back: "<path" })).toBe("./trip-thumb.svg");
    expect(coverSrc({ sky: ["red"] } as unknown as TripCover)).toBe("./trip-thumb.svg");
  });

  it.each([
    ["<script>alert(1)</script>", "not allowed"],
    ['<image href="https://example.com/a.png"/>', "not allowed"],
    ['<path onload="x()" d="M0 0"/>', "not allowed"],
    ['<path fill="url(#sky)" d="M0 0"/>', "not allowed"],
    ['<g><path d="M0 0"/>', "not closed"],
    ["</g>", "closes nothing"],
    ['<g></g></g><g fill="#fff">', "closes nothing"],
    ['<path d="M0 0" d="M1 1"/>', "twice"],
    ["Hello", "not plain SVG"],
    ["<!-- a --><g/>", "not plain SVG"],
    [" ".repeat(MAX_DRAWING + 1), "longer"],
  ])("refuses %s", (svg, why) => {
    expect(drawingProblem(svg)).toContain(why);
  });

  it("says which layer is wrong", () => {
    expect(coverProblem(cover)).toBeUndefined();
    expect(coverProblem({ ...cover, front: "<b/>" })).toBe("front: <b> is not allowed");
    expect(coverProblem({ ...cover, sky: ["#fff", "#fff", "red"] })).toContain("sky");
  });
});
