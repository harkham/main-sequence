/** Frames to watch before a decision. */
const WINDOW = 40;
/** Seconds. Any slower, and motion stops being fluid. */
const SLOW = 1 / 50;
const STEP = 0.8;
const LOWEST = 0.5;

/**
 * Trades resolution for fluidity when the graphics card cannot keep up.
 *
 * Browsers also slow down on purpose, to save a battery. Drawing fewer pixels
 * is then useless, so when it brings nothing the resolution is given back.
 */
export class Quality {
  /** Share of the full resolution, on each axis. */
  value = 1;

  // The first frames are slow for another reason: shaders are being compiled.
  #frames = -WINDOW;
  #time = 0;
  /** What there was before the current attempt, or null. */
  #before: { value: number; average: number } | null = null;
  #rest = 0;
  #patience = 8;

  /** Takes the duration of the last frame, in seconds. True if `value` changed. */
  observe(delta: number): boolean {
    // A hidden tab, not a slow picture.
    if (delta > 0.25 || ++this.#frames <= 0) return false;
    this.#time += delta;
    if (this.#frames < WINDOW) return false;
    const average = this.#time / this.#frames;
    this.#frames = 0;
    this.#time = 0;
    if (this.#rest > 0) {
      this.#rest--;
      return false;
    }

    const before = this.#before;
    if (before && average < before.average * 0.92) this.#before = null;
    // Screens refresh at fixed moments, so one step can be too small to show.
    // After two steps without any gain, give up for a while.
    else if (before && this.value <= before.value * STEP * STEP * 1.01) {
      this.value = before.value;
      this.#before = null;
      this.#rest = this.#patience;
      this.#patience *= 2;
      return true;
    }

    if (average < SLOW || this.value <= LOWEST) return false;
    this.#before ??= { value: this.value, average };
    this.value = Math.max(LOWEST, this.value * STEP);
    return true;
  }
}
