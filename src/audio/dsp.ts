/**
 * The toolbox behind the sound. Nothing is recorded: every sound is an equation,
 * as every picture is. No browser here, so tests can listen with numbers.
 */

import { random } from '../core/random.ts';

export interface Sound {
  /** Samples a second. Dark sounds get by with half as many. */
  rate: number;
  left: Float32Array<ArrayBuffer>;
  right: Float32Array<ArrayBuffer>;
}

const TAU = Math.PI * 2;

export const silence = (seconds: number, rate: number): Sound => {
  const size = Math.round(seconds * rate);
  return { rate, left: new Float32Array(size), right: new Float32Array(size) };
};

/** From a MIDI note to a frequency. 69 is the A of orchestras, 440 Hz. */
export const pitch = (note: number) => 440 * 2 ** ((note - 69) / 12);
export const decibels = (gain: number) => 20 * Math.log10(Math.max(1e-9, gain));
export const gainOf = (level: number) => 10 ** (level / 20);

/** In-place inverse Fourier transform, without the division by the size. */
export function inverseFourier(re: Float64Array, im: Float64Array) {
  const size = re.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i >= j) continue;
    const a = re[i] ?? 0;
    const b = im[i] ?? 0;
    re[i] = re[j] ?? 0;
    im[i] = im[j] ?? 0;
    re[j] = a;
    im[j] = b;
  }
  for (let span = 2; span <= size; span *= 2) {
    const half = span / 2;
    const stepR = Math.cos(TAU / span);
    const stepI = Math.sin(TAU / span);
    // Twiddles are the same for every block: walk the blocks inside.
    let wr = 1;
    let wi = 0;
    for (let k = 0; k < half; k++) {
      for (let i = k; i < size; i += span) {
        const j = i + half;
        const xr = re[j] ?? 0;
        const xi = im[j] ?? 0;
        const tr = xr * wr - xi * wi;
        const ti = xr * wi + xi * wr;
        const ur = re[i] ?? 0;
        const ui = im[i] ?? 0;
        re[j] = ur - tr;
        im[j] = ui - ti;
        re[i] = ur + tr;
        im[i] = ui + ti;
      }
      const next = wr * stepR - wi * stepI;
      wi = wr * stepI + wi * stepR;
      wr = next;
    }
  }
}

/** Low notes stay in the middle, where a small speaker needs them. */
const spread = (frequency: number) =>
  Math.min(1, Math.max(0, Math.log2(Math.max(1, frequency) / 90) / 2));

/**
 * A sound that never ends: a spectrum with random phases, turned into samples. It
 * repeats without a seam, by construction, and each ear hears its own phases.
 */
export function endless(size: number, rate: number, seed: number, amplitude: Float64Array): Sound {
  const next = random(seed);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const half = size / 2;
  for (let k = 1; k < half; k++) {
    const a = amplitude[k] ?? 0;
    if (a < 1e-7) continue;
    const phase = next() * TAU;
    const other = phase + (next() - 0.5) * TAU * spread((k * rate) / size);
    const lr = a * Math.cos(phase);
    const li = a * Math.sin(phase);
    const rr = a * Math.cos(other);
    const ri = a * Math.sin(other);
    // One transform for two ears: the left one is real, the right one imaginary.
    re[k] = lr - ri;
    im[k] = li + rr;
    re[size - k] = lr + ri;
    im[size - k] = rr - li;
  }
  inverseFourier(re, im);
  return { rate, left: Float32Array.from(re), right: Float32Array.from(im) };
}

export interface Partial {
  /** Its frequency over that of the note. */
  ratio: number;
  gain: number;
  /** How far it is smeared, in hundredths of a semitone. */
  cents: number;
}

/**
 * A choir, or an orchestra, of one note: each partial is a narrow band and not a
 * line, as when many play together. This is the PADsynth of Nasca Octavian Paul.
 */
export function ensemble(
  size: number,
  rate: number,
  seed: number,
  frequency: number,
  partials: Partial[],
): Sound {
  const amplitude = new Float64Array(size / 2);
  for (const { ratio, gain, cents } of partials) {
    const centre = (frequency * ratio * size) / rate;
    if (centre >= size * 0.45) continue;
    const width = Math.max(0.6, centre * (2 ** (cents / 1200) - 1));
    const from = Math.max(1, Math.floor(centre - 3 * width));
    const to = Math.min(size / 2 - 1, Math.ceil(centre + 3 * width));
    for (let k = from; k <= to; k++) {
      const x = (k - centre) / width;
      // Same energy whatever the width.
      amplitude[k] = (amplitude[k] ?? 0) + (gain * Math.exp(-x * x)) / Math.sqrt(width);
    }
  }
  return endless(size, rate, seed, amplitude);
}

/** Noise with a given spectrum, without a seam. */
export function noise(
  size: number,
  rate: number,
  seed: number,
  shape: (frequency: number) => number,
): Sound {
  const next = random(seed ^ 0x5bd1e995);
  const amplitude = new Float64Array(size / 2);
  for (let k = 1; k < size / 2; k++) {
    // Natural noise: the energy of each band is itself a matter of chance.
    const chance = Math.sqrt(-Math.log(1 - next() * 0.999999));
    amplitude[k] = shape((k * rate) / size) * chance;
  }
  return endless(size, rate, seed, amplitude);
}

/** 1 inside a band, with slopes in decibels an octave outside. */
export const band = (from: number, to: number, slope = 12) => {
  const power = slope / 6.02;
  return (f: number) => (f < from ? (f / from) ** power : f > to ? (to / f) ** power : 1);
};

/** A state-variable filter which stays stable while its frequency moves. */
export class Filter {
  low = 0;
  band = 0;
  high = 0;
  readonly #rate: number;
  #a = 0;
  #b = 0;
  constructor(rate: number) {
    this.#rate = rate;
  }
  run(input: number, frequency: number, resonance = 0.7) {
    const g = Math.tan((Math.PI * Math.min(frequency, this.#rate * 0.45)) / this.#rate);
    const k = 1 / resonance;
    this.high = (input - (g + k) * this.#a - this.#b) / (1 + g * (g + k));
    this.band = g * this.high + this.#a;
    this.low = g * this.band + this.#b;
    this.#a = g * this.high + this.band;
    this.#b = g * this.band + this.low;
    return this.low;
  }
}

/** A slow random curve between 0 and 1, `speed` turns a second. */
export function wander(seed: number, speed: number) {
  const next = random(seed);
  const values = Array.from({ length: 64 }, next);
  return (t: number) => {
    const x = t * speed;
    const i = Math.floor(x);
    const u = x - i;
    const a = values[i & 63] ?? 0;
    return a + ((values[(i + 1) & 63] ?? 0) - a) * u * u * (3 - 2 * u);
  };
}

/** Fills a sound one sample at a time. */
export function paint(sound: Sound, draw: (t: number, out: { l: number; r: number }) => void) {
  const out = { l: 0, r: 0 };
  const { left, right, rate } = sound;
  for (let i = 0; i < left.length; i++) {
    out.l = out.r = 0;
    draw(i / rate, out);
    left[i] = (left[i] ?? 0) + out.l;
    right[i] = (right[i] ?? 0) + out.r;
  }
  return sound;
}

export interface Mode {
  frequency: number;
  gain: number;
  /** Seconds to lose 60 decibels. */
  decay: number;
  /** Seconds to swell, for the slow modes of a large plate. */
  attack?: number;
  pan?: number;
  at?: number;
}

/** Things that are struck: each way they can vibrate rings, then dies out. */
export function strike(sound: Sound, modes: Iterable<Mode>, wrap = false) {
  const { left, right, rate } = sound;
  const size = left.length;
  for (const { frequency, gain, decay, attack = 0.002, pan = 0, at = 0 } of modes) {
    if (frequency > rate * 0.45) continue;
    const start = Math.round(at * rate);
    const length = Math.min(wrap ? size : size - start, Math.round(decay * 1.15 * rate));
    const angle = (TAU * frequency) / rate;
    const turnR = Math.cos(angle);
    const turnI = Math.sin(angle);
    const fall = 10 ** (-3 / (decay * rate));
    const rise = Math.max(1, attack * rate);
    const l = gain * Math.cos(((pan + 1) * Math.PI) / 4);
    const r = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    let x = 0;
    let y = 1;
    let level = 1;
    for (let i = 0; i < length; i++) {
      const u = i / rise;
      const swell = u < 1 ? u * u * (3 - 2 * u) : 1;
      const tail = length - i < 200 ? (length - i) / 200 : 1;
      const s = x * level * swell * tail;
      const n = wrap ? (start + i) % size : start + i;
      left[n] = (left[n] ?? 0) + s * l;
      right[n] = (right[n] ?? 0) + s * r;
      level *= fall;
      const nx = x * turnR + y * turnI;
      y = y * turnR - x * turnI;
      x = nx;
    }
  }
  return sound;
}

export function map(sound: Sound, change: (sample: number, t: number) => number) {
  for (const channel of [sound.left, sound.right])
    for (let i = 0; i < channel.length; i++) channel[i] = change(channel[i] ?? 0, i / sound.rate);
  return sound;
}

export function mix(into: Sound, other: Sound, gain = 1, at = 0) {
  const offset = Math.round(at * into.rate);
  for (const side of ['left', 'right'] as const) {
    const target = into[side];
    const source = other[side];
    const size = Math.min(source.length, target.length - offset);
    for (let i = 0; i < size; i++)
      target[i + offset] = (target[i + offset] ?? 0) + (source[i] ?? 0) * gain;
  }
  return into;
}

export const rms = ({ left, right }: Sound) => {
  let sum = 0;
  for (let i = 0; i < left.length; i++) sum += (left[i] ?? 0) ** 2 + (right[i] ?? 0) ** 2;
  return Math.sqrt(sum / (2 * left.length));
};

export const peak = ({ left, right }: Sound) => {
  let most = 0;
  for (let i = 0; i < left.length; i++)
    most = Math.max(most, Math.abs(left[i] ?? 0), Math.abs(right[i] ?? 0));
  return most;
};

/** Gives a sound a level, in decibels: an average for a loop, a peak for a hit. */
export function level(sound: Sound, target: number, measure = rms) {
  const gain = gainOf(target) / (measure(sound) || 1);
  return map(sound, (x) => x * gain);
}

/** Silent first and last samples, so that nothing clicks. */
export function edges(sound: Sound, start: number, end: number) {
  const seconds = sound.left.length / sound.rate;
  return map(sound, (x, t) => {
    const a = Math.min(1, t / Math.max(1e-6, start));
    const b = Math.min(1, Math.max(0, seconds - t - 1 / sound.rate) / Math.max(1e-6, end));
    return x * a * a * (3 - 2 * a) * b * b * (3 - 2 * b);
  });
}

/**
 * Keeps the peaks under a ceiling. It looks ahead, so it turns the volume down
 * before the peak and not after, and it does so for both ears at once.
 */
export function limit(sound: Sound, ceiling = 0.89, ahead = 0.004, release = 0.18) {
  const { left, right, rate } = sound;
  const size = left.length;
  const reach = Math.max(1, Math.round(ahead * rate));
  const wanted = new Float32Array(size);
  for (let i = 0; i < size; i++)
    wanted[i] = Math.min(
      1,
      ceiling / Math.max(1e-9, Math.abs(left[i] ?? 0), Math.abs(right[i] ?? 0)),
    );
  // Hold the lowest gain of the next few milliseconds, then smooth it.
  const held = new Float32Array(size);
  const queue: number[] = [];
  let head = 0;
  for (let i = size - 1; i >= 0; i--) {
    while (queue.length > head && (wanted[queue.at(-1) ?? 0] ?? 1) >= (wanted[i] ?? 1)) queue.pop();
    queue.push(i);
    while ((queue[head] ?? 0) > i + reach) head++;
    held[i] = wanted[queue[head] ?? i] ?? 1;
  }
  const recover = 1 - Math.exp(-1 / (release * rate));
  let gain = 1;
  let sum = reach;
  const recent = new Float32Array(reach).fill(1);
  for (let i = 0; i < size; i++) {
    const target = held[i] ?? 1;
    gain = target < gain ? target : gain + (target - gain) * recover;
    const slot = i % reach;
    sum += gain - (recent[slot] ?? 1);
    recent[slot] = gain;
    const smooth = Math.min(1, sum / reach);
    left[i] = (left[i] ?? 0) * smooth;
    right[i] = (right[i] ?? 0) * smooth;
  }
  return sound;
}
