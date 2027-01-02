import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LookupPause } from "./lookupPause";

describe("LookupPause", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("asks again by itself after a failure", () => {
    const again = vi.fn();
    const pause = new LookupPause(again);
    expect(pause.paused).toBe(false);
    pause.failed();
    expect(pause.paused).toBe(true);
    vi.advanceTimersByTime(14_999);
    expect(again).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(again).toHaveBeenCalledTimes(1);
    expect(pause.paused).toBe(false);
  });

  it("counts requests that fail together once", () => {
    const again = vi.fn();
    const pause = new LookupPause(again);
    for (let i = 0; i < 5; i++) pause.failed();
    vi.advanceTimersByTime(15_000);
    expect(again).toHaveBeenCalledTimes(1);
    // The next wait is the second one, not the sixth.
    pause.failed();
    vi.advanceTimersByTime(30_000);
    expect(again).toHaveBeenCalledTimes(2);
  });

  it("waits longer each time, up to five minutes, and starts over once it worked", () => {
    const again = vi.fn();
    const pause = new LookupPause(again);
    for (const wait of [15, 30, 60, 120, 240, 300, 300]) {
      again.mockClear();
      pause.failed();
      vi.advanceTimersByTime(wait * 1000 - 1);
      expect(again).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(again).toHaveBeenCalledTimes(1);
    }
    pause.worked();
    again.mockClear();
    pause.failed();
    vi.advanceTimersByTime(15_000);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("ends the pause at once when reset, without a late call", () => {
    const again = vi.fn();
    const pause = new LookupPause(again);
    pause.failed();
    pause.reset();
    expect(pause.paused).toBe(false);
    vi.advanceTimersByTime(600_000);
    expect(again).not.toHaveBeenCalled();
  });
});
