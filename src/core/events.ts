import { dateOfWeek, formatCount, formatMonth, formatWeeks, plural } from './format.ts';
import { type Life, timeOfWeek } from './life.ts';
import { BLACK_HOLE_MASS, clamp, commitsFromMass } from './physics.ts';
import type { EventKind, LifeEvent } from './types.ts';

interface Candidate {
  kind: EventKind;
  week: number;
  strength: number;
  title: string;
  text: string;
}

/** Captions need time to be read, so events keep their distance. */
const MIN_GAP_SECONDS = 2.6;

/** When two events compete for the same moment, the rarer one wins. */
const PRIORITY: Record<EventKind, number> = {
  ignition: 101,
  supernova: 100,
  collapse: 100,
  nova: 80,
  silence: 60,
  release: 50,
  flare: 40,
  crowd: 30,
};

export function findEvents(life: Life): LifeEvent[] {
  const { light } = life;
  // Nothing happens to a star that is not there yet.
  if (!light) return [];
  const born = Math.ceil(light.week);
  const candidates = [
    ignition(life, born),
    ...supernova(life),
    ...novas(life),
    ...flares(life),
    ...silences(life),
    ...releases(life),
    ...crowd(life),
    ...collapse(life),
  ]
    .filter(({ week }) => week >= born)
    .sort(
      (a, b) => PRIORITY[b.kind] - PRIORITY[a.kind] || b.strength - a.strength || a.week - b.week,
    );

  const kept: LifeEvent[] = [];
  for (const candidate of candidates) {
    const major = PRIORITY[candidate.kind] >= 100;
    const exploding = candidate.kind === 'supernova' && life.collapse;
    const at =
      candidate.kind === 'ignition'
        ? light.lit
        : exploding
          ? exploding.at
          : timeOfWeek(life, candidate.week);
    if (major || kept.every((other) => Math.abs(other.at - at) >= MIN_GAP_SECONDS)) {
      kept.push({ ...candidate, at });
    }
  }
  return kept.sort((a, b) => a.at - b.at);
}

/** A line never breaks between a month and its year. */
const month = (life: Life, week: number) =>
  formatMonth(dateOfWeek(life.history.startWeek, week)).replace(' ', '\u00a0');

function ignition(life: Life, week: number): Candidate {
  return {
    kind: 'ignition',
    week,
    strength: 0.4,
    title: 'First light',
    text: `The core ignites. A star is born in ${month(life, week)}.`,
  };
}

/** The project is alive and well, but its star is too heavy to go on. */
function supernova(life: Life): Candidate[] {
  if (!life.collapse) return [];
  const { week } = life.collapse;
  return [
    {
      kind: 'supernova',
      week,
      strength: 1,
      title: 'Supernova',
      text: `The project passes ${formatCount(commitsFromMass(BLACK_HOLE_MASS))} commits in ${month(life, week)}. Its core collapses into a black hole.`,
    },
  ];
}

const extent = (share: number) =>
  share >= 0.95 ? 'as many as in the whole codebase' : `${Math.round(share * 100)}% of the code`;

/** A nova: the surface is blown off, the star survives. In code, a rewrite. */
function novas(life: Life): Candidate[] {
  const { history, endWeek } = life;
  if (!history.hasLineStats) return [];
  const found: Candidate[] = [];
  let alive = 0;
  for (let w = 0; w <= endWeek; w++) {
    const added = history.additions[w] ?? 0;
    const deleted = history.deletions[w] ?? 0;
    const share = alive > 0 ? Math.min(1, deleted / alive) : 0;
    if (w >= 8 && alive > 1000 && share >= 0.3) {
      found.push({
        kind: 'nova',
        week: w,
        strength: clamp(0.5 + share / 2),
        title: 'Nova',
        text: `${formatCount(deleted)} lines deleted in one week of ${month(life, w)}, ${extent(share)}. The star survives.`,
      });
    }
    alive = Math.max(0, alive + added - deleted);
  }
  return found.sort((a, b) => b.strength - a.strength).slice(0, 3);
}

/** A flare: a week far above the usual pace. */
function flares(life: Life): Candidate[] {
  const { commits } = life.tracks;
  const found: Candidate[] = [];
  const window = 26;
  let sum = 0;
  for (let w = 0; w <= life.endWeek; w++) {
    const c = commits[w] ?? 0;
    if (w >= window) {
      const usual = Math.max(1, sum / window);
      const ratio = c / usual;
      if (ratio >= 3 && c >= 12) {
        found.push({
          kind: 'flare',
          week: w,
          strength: clamp(0.25 + ratio / 24, 0, 0.75),
          title: 'Flare',
          text: `${plural(Math.round(c), 'commit')} in one week of ${month(life, w)}, ${Math.round(ratio)} times the usual pace.`,
        });
      }
      sum -= commits[w - window] ?? 0;
    }
    sum += c;
  }
  return found.sort((a, b) => b.strength - a.strength).slice(0, 3);
}

function silences(life: Life): Candidate[] {
  const { commits } = life.history;
  const found: Candidate[] = [];
  let last = 0;
  for (let w = 1; w <= life.endWeek; w++) {
    if (!commits[w]) continue;
    const gap = w - last;
    if (gap >= 26) {
      found.push({
        kind: 'silence',
        week: last + Math.floor(gap / 2),
        strength: clamp(gap / 150),
        title: 'Silence',
        text: `No commit for ${formatWeeks(gap)}. Without fuel, the star swells and cools.`,
      });
    }
    last = w;
  }
  return found.sort((a, b) => b.strength - a.strength).slice(0, 2);
}

/** Matches v2.0.0, 18.0, release-3.0.0 or package@4.0.0, but not 4.0.0-beta.1. */
const MAJOR = /^(?:(.+)@)?(?:.*[^\d.])?(\d{1,4})\.0(?:\.0)?$/;

function releases(life: Life): Candidate[] {
  const project = life.history.repo.split('/')[1];
  const seen = new Set<string>();
  const found: Candidate[] = [];
  for (const { tag, week } of [...life.history.releases].sort((a, b) => a.week - b.week)) {
    const [, name, major] = MAJOR.exec(tag) ?? [];
    // Some repositories hold many packages. Only the main one tells the story.
    if (name && name.split('/').at(-1) !== project) continue;
    if (!major || major === '0' || seen.has(major) || week < 0 || week > life.endWeek) continue;
    seen.add(major);
    found.push({
      kind: 'release',
      week,
      strength: 0.35,
      title: `Version ${major}.0`,
      text: `Released in ${month(life, week)}.`,
    });
  }
  return found.slice(-6);
}

function crowd(life: Life): Candidate[] {
  const { authors } = life.history;
  let week = 0;
  for (let w = 1; w <= life.endWeek; w++) if ((authors[w] ?? 0) > (authors[week] ?? 0)) week = w;
  const people = authors[week] ?? 0;
  if (people < 5) return [];
  return [
    {
      kind: 'crowd',
      week,
      strength: 0.3,
      title: 'Biggest crowd',
      text: `${people} people commit in the same week of ${month(life, week)}.`,
    },
  ];
}

const ENDINGS = {
  'white-dwarf': 'Too light to explode, it will shed its layers and fade.',
  'neutron-star': 'It is heavy enough to explode.',
  'black-hole': 'Nothing falls into the black hole any more.',
} as const;

function collapse(life: Life): Candidate[] {
  if (!life.dead && !life.hypothetical) return [];
  const cause = life.hypothetical
    ? 'Imagine that every commit stops today.'
    : life.history.archived
      ? `Archived. The last commit is from ${month(
          life,
          life.history.commits.findLastIndex((c) => c > 0),
        )}.`
      : `No commit since ${month(
          life,
          life.history.commits.findLastIndex((c) => c > 0),
        )}.`;
  return [
    {
      kind: 'collapse',
      week: life.endWeek,
      strength: 1,
      title: life.collapse ? 'The last meal' : 'Out of fuel',
      text: `${cause} ${ENDINGS[life.fate]}`,
    },
  ];
}
