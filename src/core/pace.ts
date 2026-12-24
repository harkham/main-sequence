import { BIRTH, BURN, CLEAR, isSparse, type Life, stateAt, timeOfWeek } from './life.ts';
import { clamp, lerp, smoothstep } from './physics.ts';

/** Playback speed when nothing happens. */
export const FASTEST = 7;
/** Seconds of playback to look ahead. */
const WINDOW = 1.2;
/** Seconds a caption, or the name of a new planet, needs at normal speed. */
const EVENT_HOLD = 2.6;
const ARRIVAL_HOLD = 1.4;

/**
 * How fast to play the life of a star. Quiet years go by quickly, and everything
 * worth seeing keeps its normal speed: commits, a change of the star, an event, a
 * new planet, the birth and the ending.
 */
export function paceAt(life: Life, time: number): number {
  const end = BIRTH + BURN;
  if (time < BIRTH || time >= end) return 1;
  const { collapse } = life;
  if (collapse && time > collapse.at - 4 && time < collapse.at + CLEAR / collapse.haste) {
    // When today is close, slow time down so that the blast takes as long as any other.
    return time < collapse.at ? 1 : 1 / collapse.haste;
  }
  const now = stateAt(life, time);
  const next = stateAt(life, Math.min(end, time + WINDOW));
  const total = life.tracks.cumulative[life.endWeek] || 1;
  // 1 when commits arrive at the average rate of the whole project.
  const commits = ((next.commits - now.commits) / total) * (BURN / WINDOW);
  // A black hole has no surface, and only its size changes.
  const looks =
    Math.abs(Math.log((next.temperature || 1) / (now.temperature || 1))) +
    Math.abs(Math.log(next.radius / now.radius));
  const change = Math.max(commits, looks * 4);
  let pace = lerp(FASTEST, 1, smoothstep(0.02, 0.4, change));

  const hold = (at: number, seconds: number) => {
    // Speed builds up after a moment, and is gone before the next one.
    const away = time < at ? at - time : time - at - seconds;
    pace = Math.min(pace, 1 + 3 * Math.max(0, away));
  };
  const { light } = life;
  if (isSparse(light) && light) hold(light.at, light.lit - light.at);
  for (const { at } of life.events) hold(at, EVENT_HOLD);
  if (collapse && time < collapse.at) hold(collapse.at - 4, 4);
  for (const { firstWeek } of life.history.contributors)
    hold(timeOfWeek(life, firstWeek), ARRIVAL_HOLD);
  // Let the last state of a living star, or the start of an ending, sink in.
  hold(end, 0);
  return clamp(pace, 1, FASTEST);
}
