/**
 * Runs `fn` for every entry, at most `limit` at a time. After a failure nothing new starts; it rejects with
 * the first error, but only once everything already running has finished, so nothing goes on behind the caller.
 */
export async function eachLimit<T>(list: readonly T[], limit: number, fn: (entry: T) => Promise<void>): Promise<void> {
  let next = 0;
  const errors: unknown[] = [];
  const worker = async () => {
    while (!errors.length && next < list.length) {
      try {
        await fn(list[next++]);
      } catch (err) {
        errors.push(err);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  if (errors.length) throw errors[0];
}

/** Trips downloaded at once: quicker than one by one, and far from Drive's limits. */
export const DOWNLOADS = 4;
