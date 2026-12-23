import { type Contributor, type History, type Release, WEEK } from '../core/types.ts';

/** The parts of the GitHub REST responses that Main Sequence reads. */
export interface RepoResponse {
  full_name: string;
  description: string | null;
  archived: boolean;
  stargazers_count: number;
  language: string | null;
}
export interface ContributorStats {
  total: number;
  author: { login: string } | null;
  weeks: { w: number; a: number; d: number; c: number }[];
}
export interface ReleaseResponse {
  tag_name: string;
  published_at: string | null;
  draft: boolean;
}

export interface RawRepo {
  repo: RepoResponse;
  languages: Record<string, number>;
  stats: ContributorStats[];
  releases: ReleaseResponse[];
  /** From the pagination header of the commits endpoint. Null if unknown. */
  totalCommits: number | null;
}

/** As many planets as one can tell apart. */
const MAX_PLANETS = 9;

/** Commits can carry any date. A lone one, years before the rest, is a wrong clock. */
const STRAY_GAP = 104;
const STRAY_SHARE = 0.001;

export function aggregate(raw: RawRepo, now: number): History {
  const weeks = new Map<number, { c: number; a: number; d: number; n: number }>();
  for (const { weeks: list } of raw.stats) {
    for (const { w, a, d, c } of list) {
      if (c === 0 || w > now) continue;
      const bucket = weeks.get(w) ?? { c: 0, a: 0, d: 0, n: 0 };
      bucket.c += c;
      bucket.a += a;
      bucket.d += d;
      bucket.n += 1;
      weeks.set(w, bucket);
    }
  }
  if (weeks.size === 0) throw new Error('This repository has no commits to observe.');

  const attributed = raw.stats.reduce((sum, s) => sum + s.total, 0);
  const active = [...weeks.keys()].sort((a, b) => a - b);
  const startWeek = active[strayPrefix(active, weeks, attributed)] ?? now;
  const length = Math.floor(((active.at(-1) ?? startWeek) - startWeek) / WEEK) + 1;
  const indexOf = (seconds: number) => Math.floor((seconds - startWeek) / WEEK);

  const column = (key: 'c' | 'a' | 'd' | 'n') => {
    const values = new Array<number>(length).fill(0);
    for (const [w, bucket] of weeks) {
      const i = indexOf(w);
      if (i >= 0) values[i] = bucket[key];
    }
    return values;
  };
  const additions = column('a');

  return {
    schema: 1,
    repo: raw.repo.full_name,
    description: raw.repo.description ?? '',
    archived: raw.repo.archived,
    stars: raw.repo.stargazers_count,
    language: raw.repo.language,
    languages: languageShares(raw.languages),
    startWeek,
    fetchedAt: now,
    totalCommits: Math.max(raw.totalCommits ?? 0, attributed),
    commits: column('c'),
    additions,
    deletions: column('d'),
    authors: column('n'),
    hasLineStats: additions.some((n) => n > 0),
    contributorCount: raw.stats.length,
    contributors: topContributors(raw.stats, indexOf),
    releases: raw.releases.flatMap((r): Release[] => {
      if (r.draft || !r.published_at) return [];
      const week = indexOf(Date.parse(r.published_at) / 1000);
      return week >= 0 ? [{ tag: r.tag_name, week }] : [];
    }),
  };
}

function strayPrefix(active: number[], weeks: Map<number, { c: number }>, total: number): number {
  let seen = 0;
  let start = 0;
  for (let i = 0; i + 1 < active.length; i++) {
    const week = active[i] ?? 0;
    const next = active[i + 1] ?? 0;
    seen += weeks.get(week)?.c ?? 0;
    if (seen > total * STRAY_SHARE) break;
    if ((next - week) / WEEK > STRAY_GAP) start = i + 1;
  }
  return start;
}

function languageShares(bytes: Record<string, number>): [string, number][] {
  const total = Object.values(bytes).reduce((sum, n) => sum + n, 0) || 1;
  return Object.entries(bytes)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name, n]) => [name, Math.round((n / total) * 1000) / 1000]);
}

const isBot = (login: string) => /\[bot\]$|-bot$|^bot-|bors|robot$/i.test(login);

function topContributors(
  stats: ContributorStats[],
  indexOf: (seconds: number) => number,
): Contributor[] {
  return stats
    .filter((s) => s.author && !isBot(s.author.login))
    .sort((a, b) => b.total - a.total)
    .slice(0, MAX_PLANETS)
    .map((s) => {
      const active = s.weeks.filter((w) => w.c > 0).map((w) => Math.max(0, indexOf(w.w)));
      return {
        login: s.author?.login ?? '',
        commits: s.total,
        firstWeek: Math.min(...active),
        lastWeek: Math.max(...active),
      };
    })
    .sort((a, b) => a.firstWeek - b.firstWeek);
}
