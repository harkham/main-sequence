import type { Life } from './life.ts';
import { clamp, lerp, smoothstep } from './physics.ts';
import { WEEK } from './types.ts';

export const DUEL_END = 30;
export const RELEASE = 25;
export const REVEAL = 27.5;
const STEPS = 60;
const DECAY = 2 ** (-1 / 13);
const TAU = 2 * Math.PI;
type Side = 0 | 1;
type Pair = readonly [Life, Life];
const SUNDAY = 3 * 86400;
const toWeek = (seconds: number) => Math.floor((seconds - SUNDAY) / WEEK);

/** Both stars experience the same Sundays. End before the unfinished week unless
 * a project is brand new. Skip trailing silence when both have stopped. */
function calendar(pair: Pair) {
  const starts = pair.map((l) => toWeek(l.history.startWeek));
  const last = Math.max(
    ...pair.map((l) => toWeek(l.history.startWeek) + l.tracks.commits.findLastIndex((c) => c > 0)),
  );
  const complete = Math.min(...pair.map((l) => toWeek(l.history.fetchedAt))) - 1;
  const end = Math.min(last, Math.max(complete, ...starts));
  const start = Math.max(Math.min(...starts), end - 153);
  return { start, end };
}

/** Older commits still pull at the start of the film. Even when a project
 * retires, let its influence decay through the other project's active weeks. */
function forces(life: Life, start: number, end: number) {
  const first = toWeek(life.history.startWeek);
  const mass = new Float64Array(end - start + 1);
  const activity = new Float64Array(mass.length);
  const commits = life.tracks.commits;
  let fuel = 0;
  for (let week = first; week <= end; week++) {
    const i = week - first;
    fuel = fuel * DECAY + (commits[i] ?? 0);
    if (week < start) continue;
    mass[week - start] = Math.sqrt(fuel);
    const pace =
      0.43 * (commits[i] ?? 0) +
      0.26 * (commits[i - 1] ?? 0) +
      0.16 * (commits[i - 2] ?? 0) +
      0.1 * (commits[i - 3] ?? 0) +
      0.05 * (commits[i - 4] ?? 0);
    activity[week - start] = Math.min(1.45, pace / 97);
  }
  return { mass, activity };
}

// Give the last few weeks time to play out, even in a three-year film.
function weekAt(time: number, span: number) {
  if (time < 15) return (span / 153) * ((112 * time) / 15);
  if (time < 18) return (span / 153) * (112 + 6 * (time - 15));
  if (time < 21) return (span / 153) * (130 + 5 * (time - 18));
  return span * (1 - (8 / 153) * clamp((RELEASE - time) / 4));
}
function sample(values: Float64Array, index: number) {
  const i = Math.floor(index);
  const a = values[i] ?? 0;
  return lerp(a, values[i + 1] ?? a, index - i);
}

/** Integrate angular velocity once. Scrubbing back over an upset must give
 * the same positions and flares as arriving there in real time. */
export function planDuel(pair: Pair) {
  const { start, end } = calendar(pair);
  const span = end - start;
  const sides = [forces(pair[0], start, end), forces(pair[1], start, end)] as const;
  const lead = (sides[0].mass[span] ?? 0) - (sides[1].mass[span] ?? 0);
  const winner: Side | null = lead === 0 ? null : lead > 0 ? 0 : 1;
  const count = RELEASE * STEPS + 1;
  const angles = new Float64Array(count);
  const orbits = new Float64Array(count);
  const shifts = new Float64Array(count);
  const heat = (side: Side, t: number) =>
    sample(sides[side].activity, weekAt(Math.max(0, t), span));
  const pulse = (side: Side, t: number) =>
    0.52 * heat(side, t) + 0.3 * heat(side, t - 0.13) + 0.18 * heat(side, t - 0.26);
  let angle = 0,
    shift = 0;
  for (let i = 0; i < count; i++) {
    const t = i / STEPS;
    const week = weekAt(t, span);
    const a = sample(sides[0].mass, week),
      b = sample(sides[1].mass, week);
    const pull = (pulse(0, t) + pulse(1, t)) * 0.5;
    const energy = smoothstep(17, 24.8, t);
    const r = 0.758 - 0.087 * pull + 0.026 * Math.sin(t * 1.14) - 0.225 * energy;
    const speed =
      0.87 *
      (0.74 / r) ** 1.5 *
      (1 + 0.09 * pull + 0.38 * energy) *
      (1 - 0.7 * smoothstep(23.8, 25, t));
    if (i) angle += speed / STEPS;
    // Keep even the lighter star visible when one repository dwarfs the other.
    shift = lerp(shift, clamp((a - b) / (a + b || 1), -0.32, 0.32), 0.083);
    angles[i] = angle;
    orbits[i] = r;
    shifts[i] = shift;
  }
  // Release the runner-up along the tangent, clear of the winning star.
  const aim = 1.3 - (winner === 0 ? Math.PI : 0) - angle;
  const turn = aim - TAU * Math.round(aim / TAU);
  return { start, span, angles, orbits, shifts, turn, pulse, winner };
}

export type Duel = ReturnType<typeof planDuel>;
export type Body = readonly [x: number, y: number, z: number, radius: number];

export function duelAt(duel: Duel, seconds: number) {
  const time = clamp(seconds, 0, DUEL_END);
  const { winner } = duel;
  const u = Math.min(time, RELEASE);
  const after = time - RELEASE;
  const settle = smoothstep(0.03, 1.88, after);
  const charge = smoothstep(19, 24.9, u);
  const phase =
    sample(duel.angles, u * STEPS) +
    duel.turn * smoothstep(0, 24, u) +
    (winner === null ? Math.max(after, 0) * 0.62 : 0);
  const orbit = sample(duel.orbits, u * STEPS);
  const tilt = lerp(
    0.46 + 0.19 * Math.sin(0.48 * u + 0.28) + 0.057 * Math.cos(u * 0.97),
    0.72,
    charge,
  );
  const roll = lerp(0.24 + 0.19 * Math.sin(0.35 * u) - 0.062 * Math.cos(0.66 * u), 0.095, charge);
  const heat = (j: Side) => duel.pulse(j, u) * (1 - smoothstep(-0.32, 0.82, after));
  const pulse: [number, number] = [heat(0), heat(1)];
  const radius =
    0.272 - 0.045 * charge + 0.008 * Math.sin(u * 1.25) + 0.017 * (pulse[0] + pulse[1] - 0.7);
  const flash = smoothstep(-0.21, 0.07, after) * (1 - smoothstep(0.07, 0.84, after));
  const shift = sample(duel.shifts, u * STEPS) * 0.74;
  const body = (j: Side): Body => {
    const a = phase + (1 - j) * Math.PI;
    const grav = (j === 0 ? 1 : -1) * shift;
    const distance = orbit * (1 - grav);
    const dx = distance * Math.cos(a),
      dy = distance * Math.sin(a) * tilt;
    const z = distance * Math.sin(a) * Math.sqrt(1 - tilt * tilt);
    const x = dx * Math.cos(roll) - dy * Math.sin(roll),
      y = dx * Math.sin(roll) + dy * Math.cos(roll);
    const r = radius * (1 + 0.037 * pulse[j] + 0.44 * grav);
    if (after <= 0 || winner === null) return [x, y, z, r];
    if (j === winner) {
      const coast = after * Math.exp(-after * 3);
      pulse[j] += 0.46 * settle + 0.84 * flash;
      return [
        x * (1 - settle) - 0.38 * coast,
        lerp(y, 0.085, settle) + 0.16 * coast,
        z * (1 - settle),
        lerp(r, 0.374, settle) + 0.053 * flash,
      ];
    }
    const leap = after * (0.55 + after * 1.48);
    return [
      x + leap,
      y + 0.22 * leap - 0.12 * after,
      z - 1.4 * after,
      r * (1 - smoothstep(0.43, 1.71, after)),
    ];
  };
  return {
    time,
    after,
    phase,
    orbit,
    tilt,
    roll,
    shift,
    flash,
    pulse,
    zoom: 1 + 0.036 * Math.sin(0.47 * u) + 0.08 * charge - 0.038 * flash,
    stars: [body(0), body(1)] as const,
    wave: after > 0 ? (winner ?? 0.5) : 0.5,
    date: SUNDAY + WEEK * (duel.start + Math.floor(weekAt(u, duel.span))),
  };
}

export type DuelFrame = ReturnType<typeof duelAt>;
