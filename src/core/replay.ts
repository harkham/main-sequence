import {
  BIRTH,
  BURN,
  burn,
  EPILOGUE,
  type FirstLight,
  formationAt,
  hasEpilogue,
  isSparse,
  type Life,
  SPARK,
  type StarState,
  stateAt,
  timeOfWeek,
} from './life.ts';
import { clamp, lerp, luminosityOf, massFromCommits, smoothstep } from './physics.ts';
import type { Scene } from './profile.ts';
import { settledAfter } from './stargazers.ts';

/** Seconds around the ignition: the cloud falls in on the way, and fusion starts. */
const APPROACH = 1.2;
const SETTLED = 0.35;
/** Let the leftover dust keep orbiting while the commit counter waits for the rings. */
export const formationTime = (age: number) =>
  age < SETTLED ? BIRTH * clamp((age + APPROACH) / (APPROACH + SETTLED)) : BIRTH + age - SETTLED;
/** Seconds from the fifth commit of a small project to a star that is fully lit. */
const CATCH = SETTLED - ((SPARK / BIRTH) * (APPROACH + SETTLED) - APPROACH);
/** Share of the visit kept for the weeks with commits, however long the silence after. */
const BUSY = 0.74;
/** Share of the burning act when an ending follows. */
const BURNT = 0.55;

/** Times relative to ignition. The film and its meteor trails share this clock. */
export function replayTiming(scene: Scene, life: Life) {
  const end = scene.leave - scene.time - 0.3;
  const settled = settledAfter(scene.project.stars);
  const duration = (end - settled) * (hasEpilogue(life) ? BURNT : 1);
  // Include the current week, even if it is only a few hours old.
  const weeks = life.history.commits.findLastIndex((c) => c > 0) + 1;
  const endWeek = Math.max(life.endWeek, weeks);
  const busy = weeks < endWeek ? Math.max(BUSY, weeks / endWeek) : 1;
  return {
    end,
    burnEnd: settled + duration,
    weekAt(age: number) {
      const burning = clamp((age - settled) / duration);
      return burning < busy
        ? (weeks * burning) / busy
        : lerp(weeks, endWeek, (burning - busy) / (1 - busy || 1));
    },
    atWeek(week: number) {
      if (week >= endWeek) return settled + duration;
      const spent =
        week <= weeks
          ? (busy * week) / Math.max(1, weeks)
          : lerp(busy, 1, (week - weeks) / (endWeek - weeks));
      return settled + duration * spent;
    },
  };
}

/**
 * When the star lights up, in seconds after the arrival of the camera. Most of them do
 * as it arrives. A small project first has to reach its fifth commit in front of us.
 */
export function replayLight(scene: Scene, life: Life): FirstLight | null {
  const { light } = life;
  if (!light) return null;
  if (!isSparse(light)) return { at: SETTLED - CATCH, lit: SETTLED, week: 0 };
  const timing = replayTiming(scene, life);
  // Here the commits of a week arrive after it starts, not before.
  const at = Math.min(timing.atWeek(light.week + 1), timing.burnEnd - 0.05);
  return { at, lit: Math.min(timing.burnEnd, at + CATCH), week: light.week };
}

/** The brightest moment of that ignition. For most stars, it is the arrival itself. */
export const flashOfLight = ({ at }: FirstLight) => at + CATCH - SETTLED;

/** Commits so far, counted from the start of each week. */
function countAt(life: Life, week: number) {
  const { cumulative } = life.tracks;
  const index = Math.min(Math.floor(week), cumulative.length - 1);
  const before = cumulative[index - 1] ?? 0;
  return lerp(before, cumulative[index] ?? before, clamp(week - index));
}

/**
 * The whole life of a repository, fitted in one visit of the film. The view of a
 * single repository gives every week the same time. Here a young project would be
 * over at once, so the camera lingers on the weeks when something happened, and
 * the commits of a week arrive one after the other.
 */
export function replayAt(scene: Scene, life: Life, seconds: number): StarState {
  const age = seconds - scene.time;
  const timing = replayTiming(scene, life);
  const counted = (t: number) => countAt(life, timing.weekAt(t));
  const formation = formationAt(replayLight(scene, life), counted, age, formationTime(age));
  if (age < SETTLED) return grow(stateAt(life, formationTime(age), formation), life, 0);
  if (age < settledAfter(scene.project.stars))
    return grow(stateAt(life, timeOfWeek(life, 0), formation), life, 0);
  if (age < timing.burnEnd || !hasEpilogue(life)) {
    const week = timing.weekAt(age);
    return grow(stateAt(life, timeOfWeek(life, week), formation), life, week);
  }
  const after = (age - timing.burnEnd) / (timing.end - timing.burnEnd);
  return stateAt(life, BIRTH + BURN + EPILOGUE * after);
}

/** Gives the star the mass of the commits counted so far. */
function grow(state: StarState, life: Life, week: number): StarState {
  const commits = countAt(life, week);
  // A star that collapses has left the laws of burning ones.
  if (state.implosion > 0 || state.phase === 'swelling') {
    return { ...state, commits: Math.round(commits) };
  }
  const mass = massFromCommits(commits);
  const { temperature, radius } = burn(mass, state.vitality);
  return {
    ...state,
    mass,
    temperature,
    radius,
    commits: Math.round(commits),
    luminosity: luminosityOf(radius, temperature) * smoothstep(0, 1, state.ignition),
  };
}
