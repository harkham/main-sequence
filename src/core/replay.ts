import {
  BIRTH,
  BURN,
  burn,
  EPILOGUE,
  hasEpilogue,
  type Life,
  type StarState,
  stateAt,
  timeOfWeek,
} from './life.ts';
import { clamp, lerp, luminosityOf, massFromCommits, smoothstep } from './physics.ts';
import type { Scene } from './profile.ts';

/** Seconds around the ignition: the cloud falls in on the way, and fusion starts. */
const APPROACH = 1.2;
const SETTLED = 0.35;
/** Share of the visit kept for the weeks with commits, however long the silence after. */
const BUSY = 0.74;
/** Share of the burning act when an ending follows. */
const BURNT = 0.55;

/**
 * The whole life of a repository, fitted in one visit of the film. The view of a
 * single repository gives every week the same time. Here a young project would be
 * over at once, so the camera lingers on the weeks when something happened, and
 * the commits of a week arrive one after the other.
 */
export function replayAt(scene: Scene, life: Life, seconds: number): StarState {
  const age = seconds - scene.time;
  if (age < SETTLED) {
    const state = stateAt(life, BIRTH * clamp((age + APPROACH) / (APPROACH + SETTLED)));
    return grow(state, life, 0);
  }
  const end = scene.leave - scene.time - 0.3;
  const spent = clamp((age - SETTLED) / (end - SETTLED));
  const burning = hasEpilogue(life) ? clamp(spent / BURNT) : spent;
  if (burning < 1 || !hasEpilogue(life)) {
    const weeks = life.history.commits.findLastIndex((c) => c > 0) + 1;
    // The current week has started, so its commits count too.
    const endWeek = Math.max(life.endWeek, weeks);
    const busy = weeks < endWeek ? Math.max(BUSY, weeks / endWeek) : 1;
    const week =
      burning < busy
        ? (weeks * burning) / busy
        : lerp(weeks, endWeek, (burning - busy) / (1 - busy || 1));
    return grow(stateAt(life, timeOfWeek(life, week)), life, week);
  }
  return stateAt(life, BIRTH + BURN + EPILOGUE * ((spent - BURNT) / (1 - BURNT)));
}

/** Counts commits from the start of each week, and gives the star the mass they make. */
function grow(state: StarState, life: Life, week: number): StarState {
  const { cumulative } = life.tracks;
  const index = Math.min(Math.floor(week), cumulative.length - 1);
  const before = cumulative[index - 1] ?? 0;
  const commits = lerp(before, cumulative[index] ?? before, clamp(week - index));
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
