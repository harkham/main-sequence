import type { History } from '../core/types.ts';
import type { Galaxy, Project } from './explore.ts';

// Recorded on 23 December 2026 from the public repository list and Git at v0.1.0.
const description = 'Every GitHub repository is a star. Watch yours ignite, burn and die.';
function project(
  name: string,
  language: string | null,
  stars: number,
  birth: string,
  push: string,
): Project {
  return {
    kind: 'repo',
    name,
    repo: `harkham/${name}`,
    language,
    stars,
    description: name === 'main-sequence' ? description : null,
    archived: false,
    fork: false,
    createdAt: Date.parse(birth),
    pushedAt: Date.parse(push),
  };
}

export const demo: Galaxy = {
  mode: 'galaxy',
  target: 'harkham',
  recorded: '23 Dec 2026',
  next: null,
  items: [
    project('main-sequence', 'TypeScript', 1, '2026-12-23T19:19:39Z', '2026-12-23T19:39:59Z'),
    project('hive', 'TypeScript', 1, '2026-12-01T00:27:13Z', '2026-12-23T17:24:53Z'),
    project('parcoursIA', 'TypeScript', 1, '2026-11-28T21:45:02Z', '2026-12-03T19:30:08Z'),
    project('focus', 'JavaScript', 1, '2026-10-28T20:26:36Z', '2026-11-17T22:18:07Z'),
    project('songe', 'JavaScript', 1, '2026-11-15T22:41:35Z', '2026-11-17T13:23:54Z'),
    project('quizako', 'TypeScript', 1, '2026-07-04T18:04:48Z', '2026-11-14T22:09:00Z'),
    project('Debugeon', null, 0, '2026-12-23T19:08:14Z', '2026-12-23T19:08:16Z'),
    project('arviso', 'Vue', 0, '2026-12-01T19:24:19Z', '2026-12-01T19:24:58Z'),
    project('now-no-wait', 'TypeScript', 0, '2026-09-26T10:37:52Z', '2026-10-09T18:13:28Z'),
  ],
};

export const demoStar: History = {
  schema: 1,
  repo: 'harkham/main-sequence',
  description,
  archived: false,
  stars: 1,
  language: 'TypeScript',
  languages: [
    ['TypeScript', 0.945],
    ['CSS', 0.052],
    ['HTML', 0.003],
  ],
  startWeek: Date.parse('2026-12-20T00:00:00Z') / 1000,
  fetchedAt: Date.parse('2026-12-23T21:00:00Z') / 1000,
  totalCommits: 4,
  commits: [4],
  additions: [9943],
  deletions: [10],
  authors: [2],
  hasLineStats: true,
  contributorCount: 2,
  contributors: [{ login: 'harkham', commits: 3, firstWeek: 0, lastWeek: 0 }],
  releases: [{ tag: 'v0.1.0', week: 0 }],
};
