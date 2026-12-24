/**
 * Which notes go together. Every chord is written by hand, so that each voice moves
 * by a step or stays where it is when the chord changes.
 */

import { hash, random } from '../core/random.ts';
import type { Mood } from '../core/score.ts';

export interface Chord {
  /** Strings, from the bass up. */
  warm: readonly number[];
  /** Voices. */
  air: readonly number[];
}

/** Notes are MIDI numbers: 34 is B flat 1, 60 is the C in the middle of a piano. */
export const chords: Record<Mood, readonly Chord[]> = {
  // Open fifths: neither major nor minor, nothing is decided yet.
  cloud: [
    { warm: [34, 46, 53, 60], air: [65, 72] },
    { warm: [34, 46, 55, 60], air: [67, 72] },
    { warm: [39, 46, 53, 58], air: [65, 70] },
    { warm: [41, 48, 53, 58], air: [67, 72] },
  ],
  // B flat major, G minor, E flat major, F: the light of a star in its prime.
  bright: [
    { warm: [34, 46, 53, 58, 62], air: [60, 65, 69, 74] },
    { warm: [31, 43, 53, 58, 62], air: [60, 65, 69, 74] },
    { warm: [39, 46, 55, 58, 62], air: [62, 65, 67, 74] },
    { warm: [41, 48, 53, 58, 63], air: [60, 65, 67, 72] },
  ],
  // The same scale seen from its minor side: a red giant.
  dusk: [
    { warm: [31, 43, 50, 58, 62], air: [65, 69, 74] },
    { warm: [39, 46, 55, 62, 65], air: [67, 69, 74] },
    { warm: [36, 43, 51, 58, 62], air: [67, 70, 74] },
    { warm: [38, 45, 53, 60, 65], air: [65, 69, 72] },
  ],
  // A bass that waits, and two notes that rub.
  tense: [{ warm: [29, 41, 48, 53, 54], air: [65, 66, 72] }],
  // B flat minor, over a bass that hardly ever leaves.
  abyss: [
    { warm: [34, 41, 46, 53, 61], air: [60, 65, 68] },
    { warm: [34, 42, 49, 53, 58], air: [60, 65, 70] },
    { warm: [34, 39, 46, 54, 61], air: [58, 65, 70] },
    { warm: [29, 41, 48, 53, 58], air: [60, 65, 66] },
  ],
  ember: [
    { warm: [34, 46, 53], air: [65, 70, 72] },
    { warm: [34, 44, 53], air: [63, 70, 72] },
  ],
  glass: [
    { warm: [46, 53], air: [65, 69, 74, 77] },
    { warm: [46, 51], air: [67, 70, 74, 79] },
  ],
};

const SILENT: Chord = { warm: [], air: [] };

export function chordOf(mood: Mood, index: number): Chord {
  const list = chords[mood];
  return list[((index % list.length) + list.length) % list.length] ?? SILENT;
}

const MAJOR = [58, 60, 62, 65, 67, 70, 72, 74, 77, 79, 82, 84, 86];
const MINOR = [46, 49, 51, 53, 56, 58, 61, 63, 65, 68, 70, 73];
const scales: Record<Mood, readonly number[]> = {
  cloud: MAJOR,
  bright: MAJOR,
  // The same five notes, an octave lower: from G, they are minor.
  dusk: [50, 53, 55, 58, 60, 62, 65, 67, 70, 72, 74, 77],
  tense: [53, 54, 58, 60, 65, 66, 70, 72],
  abyss: MINOR,
  ember: [58, 60, 65, 67, 70, 72, 77, 79, 82],
  glass: [70, 72, 74, 77, 79, 82, 84, 86, 89],
};

/** Where the accents of a bar of sixteen steps fall. */
const ACCENTS = [
  1, 0.5, 0.62, 0.5, 0.82, 0.5, 0.7, 0.55, 0.92, 0.5, 0.62, 0.5, 0.78, 0.55, 0.72, 0.5,
];
/** The busier the project, the fuller the bar. */
const RHYTHMS = ['1.....1...1.....', '1..1..1...1..1..', '1..1..1.1.1..1.1', '1.11.11.1.11.111'];

/** Every repository has its own motif, drawn from its name. */
export function motifOf(name: string) {
  const next = random(hash(name) ^ 0x9e3779b9);
  const motif = [0];
  // Small steps, and now and then a leap that the next ones fill.
  for (let i = 1; i < 16; i++) {
    const before = motif[i - 1] ?? 0;
    const step = next() < 0.18 ? 3 : next() < 0.45 ? 2 : 1;
    const up = before <= 0 ? true : before >= 5 ? false : next() < 0.5;
    motif.push(i % 8 === 0 ? 0 : before + (up ? step : -step));
  }
  return motif;
}

export interface Note {
  note: number;
  /** 0 to 1. */
  force: number;
}

/**
 * The commits play the tune. Its rhythm is how busy the project is, its height the
 * commits of the week, and its shape the motif of the repository: this is the graph
 * of contributions, as a melody. Weeks without commits are rests.
 */
export function noteAt(
  mood: Mood,
  motif: readonly number[],
  step: number,
  activity: number,
): Note | null {
  const busy = Math.sqrt(Math.min(1, Math.max(0, activity)));
  const rhythm = RHYTHMS[Math.min(RHYTHMS.length - 1, Math.floor(busy * RHYTHMS.length))] ?? '1';
  const place = step % 16;
  if (rhythm[place] !== '1') return null;
  const scale = scales[mood];
  const height = busy * (scale.length - 6) + (motif[place] ?? 0);
  return {
    note: scale[Math.max(0, Math.min(scale.length - 1, Math.round(height)))] ?? 70,
    force: (ACCENTS[place] ?? 0.5) * (0.55 + 0.45 * busy),
  };
}

/** A note from nowhere, now and then, or null. */
export function chimeAt(mood: Mood, step: number): Note | null {
  if (step % 2) return null;
  const next = random(step * 2654435761);
  if (next() > 0.17) return null;
  const scale = scales[mood];
  const low = Math.floor(scale.length * 0.35);
  return {
    note: scale[low + Math.floor(next() * (scale.length - low))] ?? 70,
    force: 0.4 + 0.6 * next(),
  };
}
