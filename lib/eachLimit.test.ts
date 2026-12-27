import { expect, it } from "vitest";
import { eachLimit } from "./eachLimit";

const tick = () => new Promise((r) => setTimeout(r, 1));

it("runs everything once, never more than the limit at a time", async () => {
  let running = 0;
  let most = 0;
  const done: number[] = [];
  await eachLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    most = Math.max(most, ++running);
    await tick();
    running--;
    done.push(n);
  });
  expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(most).toBe(3);
  await eachLimit([], 3, () => Promise.reject(new Error("never called")));
});

it("after a failure starts nothing new, and waits for what is running", async () => {
  const started: number[] = [];
  const finished: number[] = [];
  const run = eachLimit([1, 2, 3, 4], 2, async (n) => {
    started.push(n);
    if (n === 1) throw new Error("offline");
    await tick();
    finished.push(n);
  });
  await expect(run).rejects.toThrow("offline");
  expect(started).toEqual([1, 2]);
  expect(finished).toEqual([2]);
});
