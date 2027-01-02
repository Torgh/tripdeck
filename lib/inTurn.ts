/**
 * Runs what it is given at most `limit` at a time, in order, and leaves a place free for `gapMs` after each.
 * What fails fails only for its own caller.
 */
export function inTurn(limit: number, gapMs = 0) {
  const waiting: (() => void)[] = [];
  let running = 0;
  const next = () => {
    // The place goes straight to the next in line, so nobody arriving now can take it as well.
    const first = waiting.shift();
    if (first) first();
    else running--;
  };
  return async <T>(ask: () => Promise<T>): Promise<T> => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      return await ask();
    } finally {
      if (gapMs) setTimeout(next, gapMs);
      else next();
    }
  };
}
