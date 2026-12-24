/**
 * The orchestra. Every instrument is computed on the visitor's machine, from the
 * same physics the pictures use, and tuned to B flat. That is the note of the
 * black hole of the Perseus cluster, 57 octaves below the middle of a piano:
 * NASA's Chandra telescope saw its waves cross the gas around it in 2003.
 */

import { random } from '../core/random.ts';
import { SPIN } from '../core/score.ts';
import {
  band,
  edges,
  ensemble,
  Filter,
  level,
  limit,
  type Mode,
  map,
  mix,
  noise,
  type Partial,
  paint,
  peak,
  pitch,
  type Sound,
  silence,
  strike,
  wander,
} from './dsp.ts';

/** B flat, on the lowest key it has on a piano. */
export const TONIC = 22;
/** Steps of the scale where nothing clashes: B flat, C, D, F and G. */
const AGREEABLE = [0, 2, 4, 7, 9];

/** One turn of the beam of a pulsar takes four of its beats, see render/pulsar.ts. */
export const BEAT = Math.PI / SPIN / 4;

/** The notes that are computed. Others play the nearest one faster or slower. */
export const WARM = [34, 46, 58, 70];
export const AIR = [58, 70, 82];
export const BELL = [58, 65, 72, 79, 86];

const LOOP = 2 ** 18;
const harmonics = (count: number, partial: (n: number) => Omit<Partial, 'ratio'>): Partial[] =>
  Array.from({ length: count }, (_, i) => ({ ratio: i + 1, ...partial(i + 1) }));
/** A resonance of the throat, or of the body of an instrument. */
const formant = (f: number, centre: number, width: number) =>
  Math.exp(-(Math.log2(f / centre) ** 2) / (2 * width * width));

/** Strings that hardly move their bows: the light of a star. */
function warm(note: number, rate: number) {
  const f = pitch(note);
  const dark = note < 50;
  const partials = harmonics(Math.min(40, Math.floor(9000 / f)), (n) => ({
    gain: n ** -1.25 * Math.exp(-(n * f) / 3800) * (n % 2 ? 1 : 0.82),
    cents: 11 + 5 * Math.sqrt(n),
  }));
  return level(
    ensemble(dark ? LOOP / 2 : LOOP, dark ? rate / 2 : rate, 101 + note, f, partials),
    -20,
  );
}

/** Voices without words, and some of the breath that carries them. */
function air(note: number, rate: number) {
  const f = pitch(note);
  const partials = harmonics(Math.min(24, Math.floor(11_000 / f)), (n) => {
    const h = n * f;
    const vowel =
      formant(h, 420, 0.75) + 0.55 * formant(h, 950, 0.5) + 0.16 * formant(h, 2900, 0.4) + 0.03;
    return { gain: vowel * n ** -0.35 * Math.exp(-h / 7000), cents: 13 + 6 * n ** 0.8 };
  });
  const voices = level(ensemble(LOOP, rate, 301 + note, f, partials), -20);
  const breath = level(
    noise(LOOP, rate, 311 + note, (x) => formant(x, Math.max(1400, 4 * f), 0.7) / Math.sqrt(x)),
    -42,
  );
  return mix(voices, breath);
}

/**
 * What a black hole would sound like if space carried sound. The lowest notes are
 * bent on purpose: that adds the overtones a small speaker can play, and the ear
 * puts back the rest.
 */
function deep(rate: number) {
  const partials = harmonics(18, (n) => ({
    gain: n ** -0.8 * Math.exp(-n / 9) * (n % 2 ? 1 : 0.7),
    cents: 5 + 2 * n ** 0.6,
  }));
  const drone = level(ensemble(LOOP / 2, rate / 2, 401, pitch(TONIC), partials), -12);
  return level(
    map(drone, (x) => Math.tanh(2.2 * x + 0.35) - Math.tanh(0.35)),
    -20,
  );
}

/** Gas in the cloud a star is born in, and the air a camera would cut through. */
const wind = (rate: number) =>
  level(
    noise(LOOP, rate, 501, (f) => (band(160, 5200, 6)(f) * (1 + formant(f, 620, 0.5))) / f ** 0.6),
    -20,
  );

/** The surface of a star boils: bubbles of plasma as wide as France, and flares. */
function fire(rate: number) {
  const size = LOOP;
  const seconds = size / rate;
  const roar = level(
    noise(size, rate, 601, (f) => band(45, 420, 9)(f) / Math.sqrt(f)),
    -20,
  );
  const hiss = level(
    noise(size, rate, 602, (f) => band(700, 3200, 9)(f) / f ** 0.5),
    -37,
  );
  // Whole numbers of turns in a loop, so that its end meets its start.
  const boil = (t: number, phase: number) => {
    const x = (Math.PI * 2 * t) / seconds;
    return (
      0.72 +
      0.16 * Math.sin(3 * x + phase) +
      0.12 * Math.sin(7 * x + 2.1 * phase) +
      0.1 * Math.sin(13 * x + 4 * phase)
    );
  };
  const { left, right } = mix(roar, hiss);
  for (let i = 0; i < size; i++) {
    left[i] = (left[i] ?? 0) * boil(i / rate, 0.4);
    right[i] = (right[i] ?? 0) * boil(i / rate, 2.6);
  }
  const next = random(603);
  const sparks: Mode[] = Array.from({ length: 90 }, () => ({
    at: next() * seconds,
    frequency: 500 * 2 ** (next() * 3),
    gain: 0.02 + 0.1 * next() ** 5,
    decay: 0.012 + 0.03 * next(),
    attack: 0.0006,
    pan: next() * 1.6 - 0.8,
  }));
  return level(strike(roar, sparks, true), -20);
}

/** Gas on its last turns. The side that comes towards us is higher and louder. */
function disc(rate: number) {
  const size = LOOP;
  const seconds = size / rate;
  const near = noise(size, rate, 701, (f) => band(180, 1500, 7)(f) / f ** 0.55);
  const far = noise(size, rate, 702, (f) => band(60, 420, 9)(f) / f ** 0.5);
  level(near, -20);
  level(far, -20);
  const out = silence(seconds, rate);
  for (let i = 0; i < size; i++) {
    // Three turns in a loop, and a clump of gas that goes round a little faster.
    const turn = (Math.PI * 2 * 3 * i) / size;
    const clump = 0.7 + 0.3 * Math.sin((Math.PI * 2 * 11 * i) / size);
    const l = 0.5 + 0.5 * Math.sin(turn);
    const r = 1 - l;
    out.left[i] =
      (near.left[i] ?? 0) * (0.15 + l * l * clump) + (far.left[i] ?? 0) * (0.4 + 0.6 * r);
    out.right[i] =
      (near.right[i] ?? 0) * (0.15 + r * r * clump) + (far.right[i] ?? 0) * (0.4 + 0.6 * l);
  }
  return level(out, -20);
}

/** Points of light that land one after the other, too many to count. */
function glitter(rate: number) {
  const seconds = LOOP / rate;
  const next = random(801);
  const drops: Mode[] = [];
  for (let i = 0; i < 260; i++) {
    const step = AGREEABLE[Math.floor(next() * AGREEABLE.length)] ?? 0;
    const frequency = pitch(TONIC + 60 + 12 * Math.floor(next() * 3) + step);
    const at = next() * seconds;
    const pan = next() * 1.9 - 0.95;
    const gain = 0.02 + 0.22 * next() ** 3;
    drops.push(
      { at, frequency, gain, decay: 0.16 + 0.5 * next(), attack: 0.002, pan },
      { at, frequency: frequency * 2.756, gain: gain * 0.22, decay: 0.09, attack: 0.001, pan },
    );
  }
  const out = silence(seconds, rate);
  return level(strike(out, drops, true), -24);
}

/**
 * Four beats of a real pulsar, PSR B0329+54. It turns in 0.7145 seconds, so the first
 * of four is also the moment when the beam on screen sweeps past.
 */
function pulse(rate: number) {
  const size = Math.round(4 * BEAT * rate);
  const out = silence(size / rate, rate);
  const next = random(901);
  const modes: Mode[] = [];
  for (let beat = 0; beat < 4; beat++) {
    const at = beat * BEAT;
    const force = beat ? 0.5 + 0.08 * next() : 1;
    // Two pulses, as in the real one: a loud one, and a shoulder after it.
    for (const [delay, gain] of [
      [0, 1],
      [0.047, 0.36],
    ] as const) {
      const pan = beat ? (next() - 0.5) * 0.5 : 0;
      modes.push(
        { at: at + delay, frequency: 58.3, gain: 0.95 * force * gain, decay: 0.34, attack: 0.004 },
        { at: at + delay, frequency: 116.5, gain: 0.5 * force * gain, decay: 0.2, attack: 0.003 },
        { at: at + delay, frequency: 233, gain: 0.2 * force * gain, decay: 0.12, attack: 0.002 },
        {
          at: at + delay,
          frequency: 932,
          gain: 0.07 * force * gain,
          decay: 0.07,
          attack: 0.001,
          pan,
        },
        {
          at: at + delay,
          frequency: 2610,
          gain: 0.06 * force * gain,
          decay: 0.03,
          attack: 0.0007,
          pan,
        },
      );
    }
  }
  strike(out, modes, true);
  // The beam goes from one ear to the other, loudest on the first beat.
  const breath = [random(902), random(903)] as const;
  const filters = [new Filter(rate), new Filter(rate)] as const;
  const period = 4 * BEAT;
  for (let i = 0; i < 2 * size; i++) {
    const t = (i % size) / rate;
    const x = ((t + period / 2) % period) - period / 2;
    const swell = Math.exp(-((x / 0.2) ** 2));
    const centre = 500 + 2600 * swell;
    filters[0].run(breath[0]() - 0.5, centre, 2.5);
    filters[1].run(breath[1]() - 0.5, centre, 2.5);
    // The first turn only fills the filters.
    if (i < size) continue;
    const pan = Math.max(-1, Math.min(1, x / 0.24));
    const n = i - size;
    out.left[n] = (out.left[n] ?? 0) + filters[0].band * swell * Math.sqrt((1 - pan) / 2) * 0.5;
    out.right[n] = (out.right[n] ?? 0) + filters[1].band * swell * Math.sqrt((1 + pan) / 2) * 0.5;
  }
  return level(out, -8, peak);
}

/** A bar of glass under a felt mallet: one commit. */
function bell(note: number, rate: number) {
  const f = pitch(note);
  const long = 2 * (440 / f) ** 0.35;
  const next = random(1000 + note);
  const modes: Mode[] = [
    [1, 1, 1],
    [1.0022, 0.46, 0.92],
    [2.001, 0.3, 0.5],
    [3.003, 0.1, 0.36],
    [4.02, 0.14, 0.24],
    [6.63, 0.05, 0.12],
    [10.2, 0.025, 0.06],
  ].map(([ratio = 1, gain = 0, decay = 0], i) => ({
    frequency: f * ratio,
    gain,
    decay: long * decay,
    attack: 0.004 / (1 + i * 0.4),
    pan: i ? (next() - 0.5) * 0.9 : 0,
  }));
  const out = strike(silence(Math.min(3, long * 1.1), rate), modes);
  const felt = new Filter(rate);
  paint(out, (t, s) => {
    if (t > 0.05) return;
    felt.run(next() - 0.5, 900, 1.2);
    s.l = s.r = felt.band * 0.5 * Math.exp(-t / 0.007);
  });
  return level(edges(out, 0.0004, 0.2), -6, peak);
}

/** A plate as wide as a room: a major release sends a wave through everything. */
function gong(rate: number) {
  const next = random(1101);
  const modes: Mode[] = [
    { frequency: pitch(34), gain: 0.9, decay: 6.5, attack: 0.012 },
    { frequency: pitch(34) * 1.003, gain: 0.5, decay: 6, attack: 0.02 },
    { frequency: pitch(41), gain: 0.5, decay: 5, attack: 0.02 },
    { frequency: pitch(46), gain: 0.55, decay: 5, attack: 0.012 },
    { frequency: pitch(53) * 1.002, gain: 0.32, decay: 4.4, attack: 0.03 },
    { frequency: pitch(58), gain: 0.3, decay: 4, attack: 0.02 },
  ];
  for (let i = 0; i < 90; i++) {
    const frequency = 150 * 2 ** (next() * 5);
    // The energy climbs from the large modes to the small ones: that is its bloom.
    modes.push({
      frequency,
      gain: (0.1 * next() + 0.03) * (300 / frequency) ** 0.45,
      decay: 4.4 * (300 / frequency) ** 0.4,
      attack: 0.03 + 0.12 * Math.log2(frequency / 150) * (0.5 + next()),
      pan: next() * 1.7 - 0.85,
    });
  }
  return level(edges(strike(silence(6.5, rate), modes), 0.001, 1.5), -4, peak);
}

/** Fusion starts. */
function ignite(rate: number) {
  const seconds = 4.5;
  const out = silence(seconds, rate);
  const sides = [random(1201), random(1202)] as const;
  const filters = [new Filter(rate), new Filter(rate)] as const;
  let phase = 0;
  paint(out, (t, s) => {
    const rise = Math.min(1, t / 0.5);
    const push = rise * rise * Math.exp(-Math.max(0, t - 0.5) / 0.75);
    const centre = 110 + 3400 * rise ** 3 * Math.exp(-Math.max(0, t - 0.45) / 0.4);
    filters[0].run(sides[0]() - 0.5, centre, 0.8);
    filters[1].run(sides[1]() - 0.5, centre, 0.8);
    phase += (Math.PI * 2 * (29 + 30 * (1 - Math.exp(-t / 0.35)))) / rate;
    const sub = Math.tanh(1.8 * Math.sin(phase)) * 0.5 * push;
    s.l = filters[0].low * push * 1.9 + sub;
    s.r = filters[1].low * push * 1.9 + sub;
  });
  return level(edges(out, 0.02, 1), -4, peak);
}

/** Seconds from the first tremor to the flash: what is left of the core falls in. */
export const RISE = 5.7;
/** The part when the core falls, see core/life.ts. */
const FALL = 1.2;
/** Seconds of silence between the two. */
const HUSH = 0.13;

function riser(rate: number) {
  const out = silence(RISE, rate);
  const sides = [random(1301), random(1302)] as const;
  const filters = [new Filter(rate), new Filter(rate)] as const;
  const phases = new Float64Array(6);
  let flutter = 0;
  paint(out, (t, s) => {
    const x = t / RISE;
    const falling = Math.min(1, Math.max(0, (t - (RISE - FALL)) / (FALL - HUSH)));
    const force = 0.05 * x + 0.35 * x ** 3 + 0.75 * falling ** 2.2;
    flutter += (Math.PI * 2 * (3 + 5 * x + 24 * falling ** 2)) / rate;
    const shake = 1 - (0.25 + 0.4 * falling) * (0.5 + 0.5 * Math.sin(flutter));
    const centre = 180 + 700 * x ** 2 + 6500 * falling ** 3;
    filters[0].run(sides[0]() - 0.5, centre, 1.6);
    filters[1].run(sides[1]() - 0.5, centre, 1.6);
    // Six strings a hair apart. The gravity of the core pulls them all upwards.
    const bend = 0.35 * x ** 2 + 26 * falling ** 2.5;
    let l = 0;
    let r = 0;
    for (let i = 0; i < 6; i++) {
      const note = [34, 41, 46, 46.13, 52.9, 58.1][i] ?? 46;
      const p = (phases[i] ?? 0) + pitch(note + bend) / rate;
      phases[i] = p - Math.floor(p);
      // A saw without its hardest edge.
      const saw = 2 * (phases[i] ?? 0) - 1;
      const soft = Math.sin(Math.PI * saw) + 0.45 * Math.sin(2 * Math.PI * saw);
      l += soft * (i % 2 ? 0.75 : 0.4);
      r += soft * (i % 2 ? 0.4 : 0.75);
    }
    // Everything ends up in one point: so does the sound.
    const wide = 1 - falling ** 2;
    const left = filters[0].band * 1.5 + l * 0.1;
    const right = filters[1].band * 1.5 + r * 0.1;
    const middle = (left + right) / 2;
    s.l = Math.tanh((middle + (left - middle) * wide) * force * shake * 2.4);
    s.r = Math.tanh((middle + (right - middle) * wide) * force * shake * 2.4);
  });
  // It stops dead before the light: the ear needs that silence to take the blow.
  edges(out, 0.4, 0);
  return level(
    map(out, (x, t) => x * Math.min(1, Math.max(0, (RISE - HUSH - t) / 0.05))),
    -5,
    peak,
  );
}

/** The core bounces, and the star is gone. */
function boom(rate: number) {
  const seconds = 9;
  const out = silence(seconds, rate);
  const sides = [random(1401), random(1402)] as const;
  const body = [new Filter(rate), new Filter(rate)] as const;
  const roll = [new Filter(rate), new Filter(rate)] as const;
  const sharp = [new Filter(rate), new Filter(rate)] as const;
  const thunder = [wander(1403, 7), wander(1404, 7)] as const;
  let sub = 0;
  let kick = 0;
  paint(out, (t, s) => {
    const white = [sides[0]() * 2 - 1, sides[1]() * 2 - 1] as const;
    sub += (Math.PI * 2 * (29 + 40 * Math.exp(-t / 0.5))) / rate;
    kick += (Math.PI * 2 * (46 + 210 * Math.exp(-t / 0.028))) / rate;
    const weight = Math.min(1, t / 0.004) * (0.75 * Math.exp(-t / 0.5) + 0.5 * Math.exp(-t / 1.9));
    const low =
      Math.tanh(2.6 * Math.sin(sub) * weight + 0.25 * weight) * 0.8 +
      Math.tanh(3 * Math.sin(kick) * Math.exp(-t / 0.16)) * 0.55;
    const cutoff = 130 + 9500 * Math.exp(-t / 0.2) + 1900 * Math.exp(-t / 1.5);
    // The pressure comes back once, softer.
    const again = t > 0.4 ? Math.exp(-(t - 0.4) / 0.5) * Math.min(1, (t - 0.4) / 0.09) : 0;
    const burst = 1.25 * Math.exp(-t / 0.2) + 0.85 * Math.exp(-t / 1.3) + 0.6 * again;
    const far = Math.min(1, t / 0.5) * Math.exp(-t / 2.4);
    for (const i of [0, 1] as const) {
      body[i].run(white[i], cutoff, 0.75);
      roll[i].run(white[i], 95 + 330 * Math.exp(-t / 2.2), 0.9);
      sharp[i].run(white[i], 2600, 0.6);
      const crack = sharp[i].high * Math.exp(-t / 0.018) * 1.3;
      const x =
        low +
        Math.tanh(body[i].low * burst * 2.2) * 0.8 +
        roll[i].low * far * (0.3 + 1.9 * thunder[i](t) ** 2) * 3 +
        crack;
      if (i) s.r = x;
      else s.l = x;
    }
  });
  // What is left of the star rains down: a few large pieces, and a cloud of sparks.
  const next = random(1405);
  const debris: Mode[] = [];
  for (let i = 0; i < 620; i++) {
    const at = 0.06 - Math.log(1 - next() * 0.97) * 1.5;
    if (at > seconds - 0.4) continue;
    const heavy = i % 9 === 0;
    debris.push({
      at,
      frequency: heavy ? 70 * 2 ** (next() * 2) : 380 * 2 ** (next() * 4.2),
      gain: (heavy ? 0.35 * next() : 0.05 + 0.42 * next() ** 4) * Math.exp(-at / 3.2),
      decay: heavy ? 0.12 + 0.2 * next() : 0.012 + 0.09 * next() ** 2,
      attack: heavy ? 0.003 : 0.0005,
      pan: (next() * 2 - 1) * Math.min(1, 0.4 + at),
    });
  }
  strike(out, debris);
  level(out, 3, peak);
  map(out, (x) => Math.tanh(x));
  return limit(edges(out, 0.0008, 2.5), 0.92);
}

/** A project throws away a third of its code: the star sheds its skin. */
function nova(rate: number) {
  const seconds = 4;
  const out = silence(seconds, rate);
  const sides = [random(1501), random(1502)] as const;
  const filters = [new Filter(rate), new Filter(rate)] as const;
  let phase = 0;
  paint(out, (t, s) => {
    const force = Math.min(1, t / 0.012) * (0.7 * Math.exp(-t / 0.3) + 0.5 * Math.exp(-t / 1.1));
    const centre = 260 + 5200 * Math.exp(-t / 0.55);
    filters[0].run(sides[0]() - 0.5, centre, 1.1);
    filters[1].run(sides[1]() - 0.5, centre, 1.1);
    phase += (Math.PI * 2 * (44 + 70 * Math.exp(-t / 0.09))) / rate;
    const thud = Math.tanh(2 * Math.sin(phase)) * Math.exp(-t / 0.32) * 0.35;
    s.l = (filters[0].band * 1.4 + filters[0].low * 0.5) * force + thud;
    s.r = (filters[1].band * 1.4 + filters[1].low * 0.5) * force + thud;
  });
  const next = random(1503);
  const sparks: Mode[] = Array.from({ length: 160 }, () => {
    const at = 0.03 - Math.log(1 - next() * 0.95) * 0.7;
    return {
      at,
      frequency: 1400 * 2 ** (next() * 2.4),
      gain: 0.01 + 0.07 * next() ** 3,
      decay: 0.02 + 0.06 * next(),
      attack: 0.0006,
      pan: next() * 1.8 - 0.9,
    };
  });
  return level(edges(strike(out, sparks), 0.001, 1.4), -4, peak);
}

/** Second at which what flies by is closest. */
export const CLOSEST = 1.5;

/** Something huge goes by. Its pitch drops as it does, as for a train. */
function pass(rate: number) {
  const out = silence(3.2, rate);
  const sides = [random(1601), random(1602)] as const;
  const filters = [new Filter(rate), new Filter(rate)] as const;
  const bass = [new Filter(rate), new Filter(rate)] as const;
  let phase = 0;
  paint(out, (t, s) => {
    const x = (t - CLOSEST) * 2.6;
    const near = 1 / (1 + x * x);
    const doppler = 1 - (0.34 * x) / Math.sqrt(1 + x * x);
    const centre = 520 * doppler * (0.55 + 1.6 * near);
    filters[0].run(sides[0]() - 0.5, centre, 1.5);
    filters[1].run(sides[1]() - 0.5, centre, 1.5);
    bass[0].run(sides[0]() - 0.5, 130 * doppler, 1.2);
    bass[1].run(sides[1]() - 0.5, 130 * doppler, 1.2);
    phase += (Math.PI * 2 * 58.3 * doppler) / rate;
    const hum = (Math.sin(phase) + 0.5 * Math.sin(2 * phase)) * 0.09;
    const pan = Math.max(-0.85, Math.min(0.85, x * 0.55));
    const force = near ** 1.4;
    s.l = (filters[0].band * 1.1 + bass[0].low * 1.6 + hum) * force * Math.sqrt((1 - pan) / 2);
    s.r = (filters[1].band * 1.1 + bass[1].low * 1.6 + hum) * force * Math.sqrt((1 + pan) / 2);
  });
  return level(edges(out, 0.2, 0.4), -5, peak);
}

/**
 * Matter on its way in, drawn out until it tears. Its light reddens, and so does its
 * voice: a dozen strings that slide down together, each a little out of tune.
 */
function plunge(rate: number) {
  const seconds = 3.2;
  const out = silence(seconds, rate);
  const sides = [random(1701), random(1702)] as const;
  const throats = [new Filter(rate), new Filter(rate)] as const;
  const gas = [new Filter(rate), new Filter(rate)] as const;
  const next = random(1703);
  const strings = Array.from({ length: 12 }, () => ({
    phase: next(),
    tune: 2 ** ((next() - 0.5) * 0.16 + (next() < 0.4 ? 1 : 0)),
    left: 0.25 + 0.75 * next(),
  }));
  let turn = 0;
  let growl = 0;
  paint(out, (t, s) => {
    const x = Math.min(1, t / 2.2);
    const f = 175 * (1 - 0.86 * x ** 1.6);
    // Each turn is faster, until the light cannot climb back.
    turn += (Math.PI * 2 * (0.7 + 6 * x ** 2)) / rate;
    growl += (Math.PI * 2 * (5 + 26 * x ** 2)) / rate;
    let l = 0;
    let r = 0;
    for (const string of strings) {
      string.phase += (f * string.tune) / rate;
      string.phase -= Math.floor(string.phase);
      const saw = 2 * string.phase - 1;
      l += saw * string.left;
      r += saw * (1.25 - string.left);
    }
    const open = 240 + 900 * (1 - x) ** 1.5;
    throats[0].run(l * 0.1, open, 1.4);
    throats[1].run(r * 0.1, open, 1.4);
    gas[0].run(sides[0]() - 0.5, open * 1.7, 1.6);
    gas[1].run(sides[1]() - 0.5, open * 1.7, 1.6);
    const rough = 1 - 0.55 * x * (0.5 + 0.5 * Math.sin(growl));
    const swell =
      Math.min(1, t / 0.6) ** 1.5 * (0.35 + 0.65 * x) * (t < 2.2 ? 1 : Math.exp(-(t - 2.2) / 0.22));
    const pan = 0.6 * Math.sin(turn) * (1 - x ** 3);
    s.l = Math.tanh((throats[0].low * 1.3 + gas[0].band) * swell * rough * 1.8) * (1 - pan);
    s.r = Math.tanh((throats[1].low * 1.3 + gas[1].band) * swell * rough * 1.8) * (1 + pan);
  });
  return level(edges(out, 0.05, 0.5), -6, peak);
}

/** Seconds of the chirp before the merger. */
export const CHIRP = 6;

/**
 * Two black holes that fall into each other, as LIGO heard them for the first time
 * in September 2015. The note follows the equation of general relativity,
 * f ∝ (t₀ − t)^(−3/8), then the new hole rings once. Slowed down thirty times.
 */
function chirp(rate: number) {
  const seconds = CHIRP + 3;
  const out = silence(seconds, rate);
  let phase = 0;
  let ring = 0;
  paint(out, (t, s) => {
    const left = Math.max(0.0035, CHIRP - t);
    const f = Math.min(330, 30 * (CHIRP / left) ** 0.375);
    const merged = t - CHIRP;
    // One waveform hands over to the other in a few thousandths of a second.
    const over = Math.min(1, Math.max(0, merged / 0.006));
    if (over < 1) {
      phase += (Math.PI * 2 * f) / rate;
      // Louder and louder, as the waves are.
      const force = 0.16 * (f / 30) ** 0.8 * Math.min(1, t / 1.5) * (1 - over);
      const l = Math.sin(phase) + 0.5 * Math.sin(2 * phase + 0.3) + 0.22 * Math.sin(3 * phase);
      const r =
        Math.sin(phase + 0.25) + 0.5 * Math.sin(2 * phase) + 0.22 * Math.sin(3 * phase + 0.6);
      s.l = Math.tanh(l * force * 1.5);
      s.r = Math.tanh(r * force * 1.5);
    }
    if (merged >= 0) {
      ring += (Math.PI * 2 * (58.3 + 270 * Math.exp(-merged / 0.045))) / rate;
      const force = (0.95 * Math.exp(-merged / 0.09) + 0.42 * Math.exp(-merged / 0.85)) * over;
      const thud = Math.tanh(1.7 * (Math.sin(ring) + 0.35 * Math.sin(2 * ring)) * force) * 0.95;
      s.l += thud;
      s.r += thud;
    }
  });
  return level(edges(out, 0.05, 1.2), -3, peak);
}

/** The space around it all: how a place as large as a cathedral answers a click. */
function space(rate: number) {
  const out = silence(6.5, rate);
  // The noise starts over before the end, when nobody can hear it any more.
  const length = LOOP;
  // High notes die first, as they do in air. Low ones are kept down, or they blur.
  const bands = [
    [30, 180, 4.6, 0.45],
    [180, 500, 5, 0.75],
    [500, 1200, 4.4, 1],
    [1200, 2800, 3.2, 1],
    [2800, 6000, 2.1, 1],
    [6000, 14_000, 1.2, 0.7],
  ] as const;
  // As loud after the reverberation as before it, in the middle of a piano: noise
  // that dies out in `d` seconds has the energy of d/13.8 seconds that do not.
  const loudness = 1 / Math.sqrt((LOOP / 2) * ((4.4 * rate) / 13.8));
  for (const [i, [from, to, decay, gain]] of bands.entries()) {
    const part = noise(length, rate, 1801 + i, band(from, to, 24));
    const fall = -6.9 / decay;
    paint(out, (t, s) => {
      const n = Math.round(t * rate) % length;
      // The first echoes thicken over a few hundredths of a second.
      const build = Math.min(1, Math.max(0, t - 0.018) / 0.09) ** 0.7;
      const e = gain * build * loudness * Math.exp(fall * t);
      s.l = (part.left[n] ?? 0) * e;
      s.r = (part.right[n] ?? 0) * e;
    });
  }
  return edges(out, 0, 0.8);
}

const each = (name: string, notes: readonly number[], make: (n: number, rate: number) => Sound) =>
  Object.fromEntries(notes.map((n) => [name + n, (rate: number) => make(n, rate)]));

/** In the order they are computed. The quick ones first: a click must be heard at once. */
export const instruments: Record<string, (rate: number) => Sound> = {
  ...each('warm', WARM, warm),
  deep,
  wind,
  ...each('air', AIR, air),
  space,
  fire,
  ...each('bell', BELL, bell),
  ignite,
  glitter,
  pass,
  gong,
  nova,
  riser,
  boom,
  disc,
  pulse,
  plunge,
  chirp,
};
