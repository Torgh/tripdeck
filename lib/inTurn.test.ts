import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inTurn } from "./inTurn";

describe("inTurn", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it("never runs more than its limit, and keeps the order", async () => {
    const run = inTurn(2);
    let now = 0;
    let most = 0;
    const started: number[] = [];
    const all = [0, 1, 2, 3, 4].map((n) =>
      run(async () => {
        started.push(n);
        most = Math.max(most, ++now);
        await wait(10);
        now--;
        return n;
      }),
    );
    await vi.runAllTimersAsync();
    expect(await Promise.all(all)).toEqual([0, 1, 2, 3, 4]);
    expect(started).toEqual([0, 1, 2, 3, 4]);
    expect(most).toBe(2);
  });

  it("keeps to its limit when one arrives just as another ends", async () => {
    const run = inTurn(1);
    let now = 0;
    let most = 0;
    const ask = async () => {
      most = Math.max(most, ++now);
      await wait(10);
      now--;
    };
    const first = run(ask).then(() => run(ask));
    const all = [first, run(ask), run(ask)];
    await vi.runAllTimersAsync();
    await Promise.all(all);
    expect(most).toBe(1);
  });

  it("goes on after a failure", async () => {
    const run = inTurn(1);
    const failed = expect(run(() => Promise.reject(new Error("no")))).rejects.toThrow("no");
    await expect(run(async () => "yes")).resolves.toBe("yes");
    await failed;
  });

  it("waits the gap after each", async () => {
    const run = inTurn(1, 1000);
    const starts: number[] = [];
    const from = Date.now();
    for (let i = 0; i < 3; i++) void run(async () => void starts.push(Date.now() - from));
    await vi.runAllTimersAsync();
    expect(starts).toEqual([0, 1000, 2000]);
    // A later one, long after the gap, starts at once.
    await vi.advanceTimersByTimeAsync(5000);
    await expect(run(async () => "now")).resolves.toBe("now");
  });
});
