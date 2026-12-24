/** The textures and transients used to sonify the simulation. */

import { random } from '../core/random.ts';
import { CHIRP, PASSING, RISER, TURN } from '../core/score.ts';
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
  type Sound,
  silence,
  strike,
  wander,
} from './dsp.ts';

/** Turns of a pulsar before the first one comes back. */
export const TURNS = 8;

const LOOP = 2 ** 18;
const harmonics = (count: number, partial: (n: number) => Omit<Partial, 'ratio'>): Partial[] =>
  Array.from({ length: count }, (_, i) => ({ ratio: i + 1, ...partial(i + 1) }));
/** A resonance of the throat, or of the body of an instrument. */
const formant = (f: number, centre: number, width: number) =>
  Math.exp(-(Math.log2(f / centre) ** 2) / (2 * width * width));

/** Low resonances, kept well below the surface noise. */
function deep(rate: number) {
  const partials = harmonics(18, (n) => ({
    gain: n ** -0.8 * Math.exp(-n / 9) * (n % 2 ? 1 : 0.7),
    cents: 5 + 2 * n ** 0.6,
  }));
  const drone = level(ensemble(LOOP / 2, rate / 2, 401, 29.135, partials), -12);
  return level(
    map(drone, (x) => Math.tanh(1.1 * x)),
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
    -31,
  );
  // Keep the modulation subtle. Changes in activity drive the larger swells.
  const boil = (t: number, phase: number) => {
    const x = (Math.PI * 2 * t) / seconds;
    return (
      0.72 +
      0.09 * Math.sin(3 * x + phase) +
      0.075 * Math.sin(7 * x + 2.1 * phase) +
      0.05 * Math.sin(13 * x + 4 * phase)
    );
  };
  const { left, right } = mix(roar, hiss);
  for (let i = 0; i < size; i++) {
    left[i] = (left[i] ?? 0) * boil(i / rate, 0.4);
    right[i] = (right[i] ?? 0) * boil(i / rate, 2.6);
  }
  const next = random(603);
  // Low and short: they burst, they do not ring.
  const bubbles: Mode[] = Array.from({ length: 130 }, () => ({
    at: next() * seconds,
    frequency: 85 * 2 ** (next() * 2.2),
    gain: 0.02 + 0.09 * next() ** 3,
    decay: 0.03 + 0.05 * next(),
    attack: 0.005,
    pan: next() * 1.6 - 0.8,
  }));
  return level(strike(roar, bubbles, true), -20);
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
    const clump = 0.7 + 0.18 * Math.sin((Math.PI * 2 * 11 * i) / size);
    const l = 0.5 + 0.31 * Math.sin(turn);
    const r = 1 - l;
    out.left[i] =
      (near.left[i] ?? 0) * (0.15 + l * l * clump) + (far.left[i] ?? 0) * (0.4 + 0.6 * r);
    out.right[i] =
      (near.right[i] ?? 0) * (0.15 + r * r * clump) + (far.right[i] ?? 0) * (0.4 + 0.6 * l);
  }
  return level(out, -20);
}

/**
 * PSR B0329+54 has a core and two outer components in its mean radio profile.
 * The separations and mean peak ratios follow the normal 13 cm profile in
 * Table 3 of https://arxiv.org/abs/1802.03710. Widths and variations are
 * illustrative. A single rotation still sounds like one short burst.
 */
function pulse(rate: number) {
  const size = Math.round(TURNS * TURN * rate);
  const out = silence(size / rate, rate);
  const next = random(901);
  const lead = (10.67 / 360) * TURN;
  const lag = (9.36 / 360) * TURN;
  const strengths = Array.from({ length: TURNS }, () => ({
    leading: 0.14 + 0.1 * next(),
    core: 0.68 + 0.32 * next(),
    trailing: 0.26 + 0.16 * next(),
  }));
  const breath = [random(902), random(903)] as const;
  const filters = [new Filter(rate), new Filter(rate)] as const;
  // Work in signed time around the nearest sweep. The first pulse straddles
  // the loop seam, so process the end of the buffer first.
  const gaussian = (x: number, width: number) => Math.exp(-((x / width) ** 2));
  const start = size - Math.round(0.08 * rate);
  for (let n = 0; n < size; n++) {
    const i = (n + start) % size;
    const t = i / rate;
    const turn = Math.round(t / TURN);
    const x = t - turn * TURN;
    if (Math.abs(x) > 0.06) continue;
    const strength = strengths[turn % TURNS];
    if (!strength) continue;
    const { leading, core, trailing } = strength;
    const swell =
      core *
      (leading * gaussian(x + lead, 0.006) +
        gaussian(x, 0.008) +
        trailing * gaussian(x - lag, 0.007));
    const centre = 500 + 900 * gaussian(x, 0.012);
    const pan = 0.25 * Math.tanh(x / 0.015);
    filters[0].run(breath[0]() - 0.5, centre, 0.85);
    filters[1].run(breath[1]() - 0.5, centre, 0.85);
    // A compact source stays near the centre, also on a single speaker.
    const centreSignal = filters[0].low;
    const side = filters[1].low * 0.3;
    out.left[i] = (centreSignal + side) * swell * Math.sqrt(1 - pan);
    out.right[i] = (centreSignal - side) * swell * Math.sqrt(1 + pan);
  }
  return level(out, -6.5, peak);
}

/** Something lands, far away and heavy: felt more than heard. */
function land(rate: number) {
  const out = silence(1.8, rate);
  const sides = [random(1001), random(1002)] as const;
  const dust = [new Filter(rate), new Filter(rate)] as const;
  let phase = 0;
  paint(out, (t, s) => {
    phase += (Math.PI * 2 * (46 + 75 * Math.exp(-t / 0.035))) / rate;
    const force = Math.min(1, t / 0.005) * (0.8 * Math.exp(-t / 0.11) + 0.3 * Math.exp(-t / 0.34));
    // Bent, so that a small speaker plays the overtones and the ear finds the note.
    const blow = Math.tanh(1.6 * Math.sin(phase) * force) * 0.3;
    const settle = Math.min(1, t / 0.012) * Math.exp(-t / 0.2);
    dust[0].run(sides[0]() - 0.5, 160 + 700 * Math.exp(-t / 0.09), 0.7);
    dust[1].run(sides[1]() - 0.5, 160 + 700 * Math.exp(-t / 0.09), 0.7);
    s.l = blow + dust[0].low * settle * 0.9;
    s.r = blow + dust[1].low * settle * 0.9;
  });
  return level(edges(out, 0.001, 0.6), -5, peak);
}

/** A major release sends a wave through everything: slow, wide, and without an edge. */
function wave(rate: number) {
  const seconds = 6;
  const out = silence(seconds, rate);
  const sides = [random(1101), random(1102)] as const;
  const filters = [new Filter(rate), new Filter(rate)] as const;
  let sub = 0;
  let turn = 0;
  paint(out, (t, s) => {
    const rise = Math.min(1, t / 0.09);
    const force = rise * rise * (0.6 * Math.exp(-t / 0.5) + 0.45 * Math.exp(-t / 1.5));
    const centre = 120 + 1250 * rise * Math.exp(-t / 0.75);
    filters[0].run(sides[0]() - 0.5, centre, 0.8);
    filters[1].run(sides[1]() - 0.5, centre, 0.8);
    sub += (Math.PI * 2 * (29.1 + 38 * Math.exp(-t / 0.2))) / rate;
    const low = Math.tanh(1.5 * Math.sin(sub) * force) * 0.28;
    // It goes away from the star on both sides, and comes back a little.
    turn += (Math.PI * 2 * 0.8) / rate;
    const sway = 0.25 * Math.sin(turn) * Math.exp(-t / 2);
    s.l = low + filters[0].low * force * 2.3 * (1 + sway);
    s.r = low + filters[1].low * force * 2.3 * (1 - sway);
  });
  return level(edges(out, 0.002, 1.8), -4, peak);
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

/** The part when the core falls, see core/life.ts. */
const FALL = 1.2;
/** Seconds of silence between the two. */
const HUSH = 0.13;

function riser(rate: number) {
  const out = silence(RISER, rate);
  const sides = [random(1301), random(1302)] as const;
  const filters = [new Filter(rate), new Filter(rate)] as const;
  let flutter = 0;
  paint(out, (t, s) => {
    const x = t / RISER;
    const falling = Math.min(1, Math.max(0, (t - (RISER - FALL)) / (FALL - HUSH)));
    const force = 0.05 * x + 0.35 * x ** 3 + 0.75 * falling ** 2.2;
    flutter += (Math.PI * 2 * (3 + 5 * x + 24 * falling ** 2)) / rate;
    const shake = 1 - (0.25 + 0.4 * falling) * (0.5 + 0.5 * Math.sin(flutter));
    const centre = 180 + 520 * x ** 2 + 3400 * falling ** 3;
    filters[0].run(sides[0]() - 0.5, centre, 0.95);
    filters[1].run(sides[1]() - 0.5, centre, 0.95);
    // Everything ends up in one point: so does the sound.
    const wide = 1 - falling ** 2;
    const left = filters[0].band + filters[0].low;
    const right = filters[1].band + filters[1].low;
    const middle = (left + right) / 2;
    s.l = Math.tanh((middle + (left - middle) * wide) * force * shake * 2.4);
    s.r = Math.tanh((middle + (right - middle) * wide) * force * shake * 2.4);
  });
  // It stops dead before the light: the ear needs that silence to take the blow.
  edges(out, 0.4, 0);
  return level(
    map(out, (x, t) => x * Math.min(1, Math.max(0, (RISER - HUSH - t) / 0.05))),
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
      Math.tanh(1.7 * Math.sin(sub) * weight) * 0.52 +
      Math.tanh(2 * Math.sin(kick) * Math.exp(-t / 0.16)) * 0.32;
    const cutoff = 130 + 9500 * Math.exp(-t / 0.2) + 1900 * Math.exp(-t / 1.5);
    // The pressure comes back once, softer.
    const again = t > 0.4 ? Math.exp(-(t - 0.4) / 0.5) * Math.min(1, (t - 0.4) / 0.09) : 0;
    const burst = 1.25 * Math.exp(-t / 0.2) + 0.85 * Math.exp(-t / 1.3) + 0.6 * again;
    const far = Math.min(1, t / 0.5) * Math.exp(-t / 2.4);
    for (const i of [0, 1] as const) {
      body[i].run(white[i], cutoff, 0.75);
      roll[i].run(white[i], 95 + 330 * Math.exp(-t / 2.2), 0.9);
      sharp[i].run(white[i], 2600, 0.6);
      const crack = sharp[i].high * Math.exp(-t / 0.018) * 0.78;
      const x =
        low +
        Math.tanh(body[i].low * burst * 2.2) * 0.8 +
        roll[i].low * far * (0.3 + 1.9 * thunder[i](t) ** 2) * 3 +
        crack;
      if (i) s.r = x;
      else s.l = x;
    }
  });
  // What is left of the star rains down: a few large pieces, and a cloud of grit.
  const next = random(1405);
  const debris: Mode[] = [];
  for (let i = 0; i < 620; i++) {
    const at = 0.06 - Math.log(1 - next() * 0.97) * 1.5;
    if (at > seconds - 0.4) continue;
    const heavy = i % 9 === 0;
    debris.push({
      at,
      frequency: heavy ? 70 * 2 ** (next() * 2) : 170 * 2 ** (next() * 3),
      gain: (heavy ? 0.23 * next() : 0.025 + 0.17 * next() ** 4) * Math.exp(-at / 3.2),
      decay: heavy ? 0.12 + 0.2 * next() : 0.01 + 0.025 * next(),
      attack: heavy ? 0.003 : 0.001,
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
  const grit: Mode[] = Array.from({ length: 160 }, () => {
    const at = 0.03 - Math.log(1 - next() * 0.95) * 0.7;
    return {
      at,
      frequency: 220 * 2 ** (next() * 2.4),
      gain: 0.01 + 0.09 * next() ** 3,
      decay: 0.01 + 0.025 * next(),
      attack: 0.001,
      pan: next() * 1.8 - 0.9,
    };
  });
  return level(edges(strike(out, grit), 0.001, 1.4), -4, peak);
}

/** Something huge goes by. Its pitch drops as it does, as for a train. */
function pass(rate: number) {
  const out = silence(3.2, rate);
  const sides = [random(1601), random(1602)] as const;
  const filters = [new Filter(rate), new Filter(rate)] as const;
  const bass = [new Filter(rate), new Filter(rate)] as const;
  let phase = 0;
  paint(out, (t, s) => {
    const x = (t - PASSING) * 2.6;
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

/** The gas turns faster as it falls in, while the spectrum shifts down. */
function plunge(rate: number) {
  const seconds = 3.2;
  const out = silence(seconds, rate);
  const sides = [random(1701), random(1702)] as const;
  const gas = [new Filter(rate), new Filter(rate)] as const;
  let turn = 0;
  let growl = 0;
  paint(out, (t, s) => {
    const x = Math.min(1, t / 2.2);
    // Each turn is faster, until the light cannot climb back.
    turn += (Math.PI * 2 * (0.7 + 6 * x ** 2)) / rate;
    growl += (Math.PI * 2 * (5 + 26 * x ** 2)) / rate;
    const open = 240 + 900 * (1 - x) ** 1.5;
    gas[0].run(sides[0]() - 0.5, open * 1.7, 1.6);
    gas[1].run(sides[1]() - 0.5, open * 1.7, 1.6);
    const rough = 1 - 0.55 * x * (0.5 + 0.5 * Math.sin(growl));
    const swell =
      Math.min(1, t / 0.6) ** 1.5 * (0.35 + 0.65 * x) * (t < 2.2 ? 1 : Math.exp(-(t - 2.2) / 0.22));
    const pan = 0.6 * Math.sin(turn) * (1 - x ** 3);
    s.l = Math.tanh((gas[0].low * 1.3 + gas[0].band) * swell * rough * 1.8) * (1 - pan);
    s.r = Math.tanh((gas[1].low * 1.3 + gas[1].band) * swell * rough * 1.8) * (1 + pan);
  });
  return level(edges(out, 0.05, 0.5), -6, peak);
}

/**
 * A time-expanded approximation of GW150914. Keep the inspiral law, soften
 * the upper harmonics and carry the phase through merger. The strain peaks
 * around 150 Hz, then the remnant settles near 250 Hz and rapidly fades.
 */
function chirp(rate: number) {
  const out = silence(CHIRP + 0.6, rate);
  let phase = 0;
  const start = 35;
  const peakHz = 150;
  const offset = CHIRP / ((peakHz / start) ** (8 / 3) - 1);
  paint(out, (t, s) => {
    const age = Math.max(0, t - CHIRP);
    const left = Math.max(0, CHIRP - t) + offset;
    const inspiral = start * ((CHIRP + offset) / left) ** 0.375;
    const f = inspiral + 100 * (1 - Math.exp(-age / 0.04));
    phase += (Math.PI * 2 * f) / rate;
    const force = (inspiral / peakHz) ** (2 / 3) * Math.min(1, t / 1.5) * Math.exp(-age / 0.105);
    const overtone = 0.16 * (1 - inspiral / peakHz);
    s.l = (Math.sin(phase) + overtone * Math.sin(2 * phase)) * force;
    s.r = s.l;
  });
  return level(edges(out, 0.05, 0.2), -3, peak);
}

/** In the order they are computed, starting with the continuous sounds. */
export const instruments: Record<string, (rate: number) => Sound> = {
  deep,
  wind,
  fire,
  disc,
  pulse,
  ignite,
  land,
  pass,
  wave,
  nova,
  riser,
  boom,
  plunge,
  chirp,
};
