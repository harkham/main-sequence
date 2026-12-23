import type { Project } from '../github/explore.ts';

export interface Moment {
  project: Project;
  kind: 'birth' | 'push';
  date: number | null;
  time: number;
  count: number;
  languages: number;
}

const day = 86_400_000;

/** The public repository listing supplies two timestamps for the film.
 * Keep separate push events only when they fall on a later UTC day. */
export function profileStory(projects: Project[]) {
  const events: Moment[] = [];
  for (const project of projects) {
    const { createdAt, pushedAt } = project;
    const birth: Moment = {
      project,
      kind: 'birth',
      date: createdAt,
      time: 0,
      count: 0,
      languages: 0,
    };
    events.push(birth);
    if (
      createdAt !== null &&
      pushedAt !== null &&
      Math.floor(pushedAt / day) > Math.floor(createdAt / day)
    ) {
      events.push({ ...birth, kind: 'push', date: pushedAt });
    }
  }
  events.sort(
    (a, b) =>
      (a.date ?? Infinity) - (b.date ?? Infinity) || a.project.repo.localeCompare(b.project.repo),
  );
  const languages = new Map<string, number>();
  const births: Moment[] = [];
  let previous: number | null = null;
  let length = 0;
  let stars = 0;
  for (const event of events) {
    const { project, date } = event;
    if (event.kind === 'birth') {
      births.push(event);
      stars += project.stars;
      const language = project.language;
      if (language) languages.set(language, (languages.get(language) ?? 0) + 1);
    }
    event.count = births.length;
    event.languages = languages.size;
    // Compress quiet periods while retaining the rhythm of bursts of work.
    const gap = date && previous ? (date - previous) / day : 0;
    length += Math.min(0.9, 0.19 * Math.log1p(gap));
    event.time = length;
    length += event.kind === 'birth' ? 1.65 : 1.04;
    previous = date;
  }
  const pace = length ? Math.min(2, Math.max(10 / length, Math.min(1, 65 / length))) : 1;
  for (const event of events) event.time = 0.6 + event.time * pace;
  const finale = 0.6 + length * pace;
  // Show every birth, but give the camera and captions one legible
  // subject at a time even for accounts with thousands of repositories.
  const highlights: Moment[] = [];
  for (const event of events) {
    const last = highlights.at(-1);
    if (!last || event.time - last.time >= 1) highlights.push(event);
  }
  return {
    events,
    highlights,
    births,
    stars,
    languages,
    finale,
    duration: Math.ceil((finale + 3.4) * 100) / 100,
  };
}

export type ProfileStory = ReturnType<typeof profileStory>;

export function momentAt(story: ProfileStory, seconds: number) {
  return story.highlights.findLast((e) => e.time <= seconds);
}
