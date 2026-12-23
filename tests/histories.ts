import { readdirSync, readFileSync } from 'node:fs';
import { type History, WEEK } from '../src/core/types.ts';

const START = Date.UTC(2015, 0, 4) / 1000;

/** A made-up repository. Every week is one entry of `commits`. */
export function history(commits: number[], changes: Partial<History> = {}): History {
  const zeros = commits.map(() => 0);
  return {
    schema: 1,
    repo: 'someone/something',
    description: '',
    archived: false,
    stars: 10,
    language: 'TypeScript',
    languages: [['TypeScript', 1]],
    startWeek: START,
    fetchedAt: START + commits.length * WEEK,
    totalCommits: commits.reduce((sum, c) => sum + c, 0),
    commits,
    additions: zeros,
    deletions: zeros,
    authors: commits.map((c) => Math.min(c, 3)),
    hasLineStats: false,
    contributorCount: 1,
    contributors: [
      { login: 'someone', commits: 1, firstWeek: 0, lastWeek: Math.max(0, commits.length - 1) },
    ],
    releases: [],
    ...changes,
  };
}

export const weeks = (count: number, commits: number) => new Array<number>(count).fill(commits);

const folder = new URL('../public/stars/', import.meta.url);

/** The real repositories of the atlas. */
export const recorded: History[] = readdirSync(folder)
  .filter((name) => name.endsWith('.json') && name !== 'index.json')
  .map((name) => JSON.parse(readFileSync(new URL(name, folder), 'utf8')) as History);
