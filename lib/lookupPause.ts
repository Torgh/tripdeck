/** How long a service that could not be reached is left alone: a little longer each time in a row. */
const FIRST_MS = 15_000;
const LONGEST_MS = 5 * 60_000;

/**
 * Keeps one kind of lookup from asking over and over while its service is out of reach, and has it ask
 * again by itself after a while. Each kind has its own, so heights that fail don't stop the routes.
 */
export class LookupPause {
  private wait = FIRST_MS;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** `again` is called when it is time to ask again. */
  constructor(private again: () => void) {}

  get paused() {
    return this.timer !== undefined;
  }

  /** The service could not be reached. Several requests failing together count once. */
  failed() {
    if (this.paused) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.again();
    }, this.wait);
    this.wait = Math.min(this.wait * 2, LONGEST_MS);
  }

  /** The service answered: the next failure starts from a short wait again. */
  worked() {
    this.wait = FIRST_MS;
  }

  /** Ends the pause at once, as when the connection is back; asking again is up to the caller. */
  reset() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.wait = FIRST_MS;
  }
}
