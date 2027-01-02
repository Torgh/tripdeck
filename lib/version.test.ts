import { describe, expect, it } from "vitest";
import { isNewer, versionLabel } from "./version";

describe("versionLabel", () => {
  it("shows a release as it is, and the commits after one", () => {
    expect(versionLabel("1.12.1")).toBe("1.12.1");
    expect(versionLabel("1.12.1-3-gabc1234")).toBe("1.12.1 + 3 (abc1234)");
  });
  it("shows nothing rather than a made-up version", () => {
    for (const v of [undefined, "", "0.0.0", "main"]) expect(versionLabel(v)).toBeUndefined();
  });
});

describe("isNewer", () => {
  it("compares numbers, not text", () => {
    expect(isNewer("1.12.10", "1.12.9")).toBe(true);
    expect(isNewer("1.9.0", "1.12.0")).toBe(false);
    expect(isNewer("2.0.0", "1.12.1")).toBe(true);
  });
  it("is quiet about the same release, commits after it, and what it can't read", () => {
    expect(isNewer("1.12.1", "1.12.1")).toBe(false);
    expect(isNewer("1.12.1", "1.12.1-3-gabc1234")).toBe(false);
    expect(isNewer("latest", "1.0.0")).toBe(false);
    expect(isNewer("1.12.1", undefined)).toBe(false);
  });
});
