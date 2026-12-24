/** What each view asks the orchestra to play. */

import type { Scene } from '../audio/conductor.ts';
import { type Life, stateAt } from '../core/life.ts';
import type { ProfileStory } from '../core/profile.ts';
import {
  type Cue,
  clashCues,
  driftMix,
  duelCues,
  filmCues,
  filmMix,
  lifeCues,
  lifeMix,
  pairMix,
} from '../core/score.ts';
import { outcome } from '../core/studio.ts';
import { replayFeast, swallowedPlanets } from '../render/plunge.ts';
import type { Store } from './store.ts';

const written = new WeakMap<object, readonly Cue[]>();
/** A story keeps its cues for as long as it does not change. */
function once(story: object, write: () => readonly Cue[]) {
  const cues = written.get(story) ?? write();
  written.set(story, cues);
  return cues;
}

const NOTHING: readonly Cue[] = [];

/** Seconds of a fall before it is over, and between two that can be told apart. */
const FALL = 1.9;
const APART = 1.3;

/** Planets do not go in silence. */
function mealCues(life: Life): Cue[] {
  const cues: Cue[] = [];
  if (!life.collapse) return cues;
  let lost = 0;
  let last = 0;
  for (let time = life.collapse.at; time <= life.duration; time += 0.1) {
    const state = stateAt(life, time);
    const now = swallowedPlanets(life, state, replayFeast(life, state));
    if (now > lost && time - last > APART) {
      const pan = now % 2 ? -0.5 : 0.5;
      cues.push({ at: time - FALL, sound: 'plunge', level: 0.3, pan });
      last = time;
    }
    lost = now;
  }
  return cues;
}

/** The view of a repository, and the tools of the studio, which share its canvas. */
export function starScene(store: Store, beam: number | undefined): Scene | null {
  const { life, time, playing, intro, studio } = store;
  if (!life) return null;
  if (intro) {
    // Behind the title, the black hole of Linux only hums.
    const mix = { ...driftMix(), deep: 0.1, disc: 0.26 };
    return { name: 'home', time: 0, playing: false, mix, cues: NOTHING };
  }
  const name = life.history.repo;
  const special = studio?.view.special;
  if (special?.kind === 'planets')
    return {
      name: `${name} planets`,
      time: 0,
      playing: false,
      mix: driftMix(),
      cues: NOTHING,
    };
  if (special?.kind === 'binary') {
    const { states, collision, falling, duel } = special;
    const { orbit = { separation: 9, sides: [-0.3, 0.3] } } = special;
    if (duel) {
      const { plan, frame } = duel;
      return {
        name: special.repos.join(' vs '),
        time: frame.time,
        playing: falling,
        mix: pairMix(states, orbit, frame.film < 0 ? null : frame.film, plan.end),
        cues: once(plan, () => duelCues(plan)),
      };
    }
    return {
      name: special.repos.join(' × '),
      time: collision ?? 0,
      playing: falling,
      mix: pairMix(states, orbit, collision),
      cues: collision === null ? NOTHING : clashCues(outcome(...states)),
    };
  }
  const future = studio?.view.future;
  if (future) {
    const mix = lifeMix(future.life, stateAt(future.life, future.time));
    return { name: `${name} later`, time: 0, playing: false, mix, cues: NOTHING, beam };
  }
  const state = stateAt(life, time);
  return {
    name: life.hypothetical ? `${name} stopped` : name,
    time,
    playing,
    mix: lifeMix(life, state),
    cues: once(life, () => [...lifeCues(life), ...mealCues(life)].sort((a, b) => a.at - b.at)),
    beam,
  };
}

/** The film of an account. */
export function filmScene(
  owner: string,
  story: ProfileStory,
  lives: ReadonlyMap<string, Life>,
  time: number,
  playing: boolean,
  beam: number | undefined,
): Scene {
  return {
    name: `@${owner}`,
    time,
    playing,
    mix: filmMix(story, lives, time),
    // The commits of the stars to come arrive during the film, in a new map.
    cues: once(lives, () => filmCues(story, lives)),
    beam,
  };
}
