import type { Project } from '../github/explore.ts';
import { clamp, lerp, smoothstep } from './physics.ts';
import { settledAfter } from './stargazers.ts';

export interface Moment {
  project: Project;
  /** Creation date, in milliseconds. */
  date: number | null;
  /** When the star lights up in the film, in seconds. */
  time: number;
  /** Repositories and languages seen so far. */
  count: number;
  languages: number;
}

/** A star the camera visits. `time` is its ignition. */
export interface Scene extends Moment {
  /** The flight towards it ends, and the flight to the next one starts. */
  arrive: number;
  leave: number;
}

/** More stops would make a long film, and tell a recruiter nothing more. */
export const MOST_SCENES = 10;
/** Seconds in front of the whole galaxy, before the dive and after the return. */
export const TITLE = 2;
const DIVE = 3.4;
export const FLIGHT = 2.3;
export const RETURN = 5.5;
/** Seconds into the return when every star is lit, and the sums appear. */
export const GATHERED = RETURN * 0.55;
const LAST_SHOT = 3.5;
/** Seconds for the whole life of a star to go by. An ending takes a little longer. */
const VISIT = 5.45;
const ENDING = 2.4;
const YEAR = 365 * 86_400_000;

const span = ({ createdAt, pushedAt }: Project) => Math.max(0, (pushedAt ?? 0) - (createdAt ?? 0));

/**
 * Largest first: the most GitHub stars. Between equals, someone's own work comes
 * before their forks, then the projects they kept working on for longest.
 */
export const byImportance = (a: Project, b: Project) =>
  b.stars - a.stars || Number(a.fork) - Number(b.fork) || span(b) - span(a);

/** The largest repositories, still in order of creation. */
function chooseScenes(births: Moment[]) {
  const largest = births.toSorted((a, b) => byImportance(a.project, b.project));
  const kept = new Set(largest.slice(0, MOST_SCENES));
  return births.filter((birth) => kept.has(birth));
}

/** Turns the public repositories of an account into a film, in order of creation. */
export function profileStory(projects: Project[], now = Date.now()) {
  const births: Moment[] = projects
    .map((project) => ({ project, date: project.createdAt, time: 0, count: 0, languages: 0 }))
    .sort(
      (a, b) =>
        (a.date ?? Infinity) - (b.date ?? Infinity) || a.project.repo.localeCompare(b.project.repo),
    );
  const languages = new Map<string, number>();
  let stars = 0;
  for (const [i, birth] of births.entries()) {
    const { language } = birth.project;
    stars += birth.project.stars;
    if (language) languages.set(language, (languages.get(language) ?? 0) + 1);
    birth.count = i + 1;
    birth.languages = languages.size;
  }

  let clock = TITLE + DIVE;
  const chosen = chooseScenes(births);
  const scenes: Scene[] = chosen.map((birth) => {
    const arrive = clock;
    const { archived, pushedAt, stars } = birth.project;
    const over = archived || (pushedAt !== null && now - pushedAt > YEAR);
    const leave = arrive + settledAfter(stars) + VISIT + (over ? ENDING : 0);
    clock = leave + FLIGHT;
    birth.time = arrive;
    return { ...birth, arrive, leave };
  });
  const finale = scenes.at(-1)?.leave ?? TITLE;
  // The other stars light up on the way: between their two neighbours, during the
  // dive, or as the camera pulls back.
  let from = { time: TITLE, count: 0 };
  for (const to of [...scenes, { time: finale + GATHERED, count: births.length + 1 }]) {
    for (let n = from.count; n < to.count - 1; n++) {
      const birth = births[n];
      if (birth)
        birth.time = lerp(from.time, to.time, (n + 1 - from.count) / (to.count - from.count));
    }
    from = to;
  }
  return {
    births,
    scenes,
    stars,
    languages,
    finale,
    duration: Math.ceil((finale + RETURN + LAST_SHOT) * 100) / 100,
  };
}

export type ProfileStory = ReturnType<typeof profileStory>;

/** The star in front of the camera, or null in flight. */
export function sceneAt(story: ProfileStory, seconds: number): Scene | null {
  const scene = story.scenes.findLast(({ time }) => time <= seconds);
  return scene && seconds < scene.leave + 0.45 ? scene : null;
}

/** Whether the picture of a star can change without the visitor noticing. */
export const isOnStage = (scene: Scene, seconds: number) =>
  seconds > scene.arrive - 1.5 && seconds < scene.leave + 1.2;

/** Travelling between two stars is travelling between two dates. */
export function dateAt(story: ProfileStory, seconds: number): number | null {
  const { births, scenes } = story;
  const index = scenes.findLastIndex(({ time }) => time <= seconds);
  // The dive starts at the first repository, and the return ends at the newest.
  const from = scenes[index] ?? births[0];
  const to = scenes[index + 1] ?? births.findLast(({ date }) => date !== null);
  const start = from?.date ?? null;
  const end = to?.date ?? null;
  if (start === null || end === null) return start;
  const leave = scenes[index]?.leave ?? TITLE;
  return lerp(start, end, smoothstep(0, 1, clamp((seconds - leave) / FLIGHT)));
}
