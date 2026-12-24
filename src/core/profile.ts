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
export const MOST_SCENES = 9;
/** Seconds in front of the whole galaxy, before the dive and after the return. */
export const TITLE = 2;
const DIVE = 3.4;
export const FLIGHT = 2.3;
export const RETURN = 5.5;
const LAST_SHOT = 3.5;
/** Seconds for the whole life of a star to go by. An ending takes a little longer. */
const VISIT = 5.45;
const ENDING = 2.4;
const YEAR = 365 * 86_400_000;

/**
 * The first and the newest repository, and between them the ones that say most:
 * the stars they were given, then how long someone kept working on them.
 */
function chooseScenes(births: Moment[]) {
  if (births.length <= MOST_SCENES) return births;
  const weight = ({ project: { stars, createdAt, pushedAt, fork } }: Moment) =>
    Math.log1p(stars) * 2 +
    Math.log1p(Math.max(0, (pushedAt ?? 0) - (createdAt ?? 0)) / 86_400_000) * 0.5 -
    (fork ? 3 : 0);
  const kept = new Set(
    births
      .slice(1, -1)
      .sort((a, b) => weight(b) - weight(a))
      .slice(0, MOST_SCENES - 2),
  );
  return births.filter((birth, i) => i === 0 || i === births.length - 1 || kept.has(birth));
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
  // The other stars light up on the way, between their two neighbours.
  for (const [i, scene] of scenes.entries()) {
    const next = scenes[i + 1];
    if (!next) break;
    for (let n = scene.count; n < next.count - 1; n++) {
      const birth = births[n];
      if (birth)
        birth.time = lerp(
          scene.time,
          next.time,
          (n + 1 - scene.count) / (next.count - scene.count),
        );
    }
  }
  const finale = scenes.at(-1)?.leave ?? TITLE;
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
  const index = story.scenes.findLastIndex(({ time }) => time <= seconds);
  const from = story.scenes[Math.max(0, index)];
  const to = story.scenes[index + 1];
  const start = from?.date ?? null;
  const end = to?.date ?? null;
  if (!from || start === null || end === null || index < 0) return start;
  return lerp(start, end, smoothstep(0, 1, clamp((seconds - from.leave) / FLIGHT)));
}
