/**
 * Records the stars of the atlas, so that the demo works without the GitHub
 * API. Responses stay in .cache for a day: an interrupted run picks up where it
 * stopped. Usage: pnpm snapshot [owner/name ...]
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { buildLife } from '../src/core/life.ts';
import type { History } from '../src/core/types.ts';
import { aggregate } from '../src/github/aggregate.ts';
import { type AtlasEntry, atlasEntry, slugOf } from '../src/github/atlas.ts';
import { fetchRepo } from '../src/github/client.ts';

/** The first one shines behind the introduction. */
const STARS: Pick<AtlasEntry, 'repo' | 'formerly'>[] = [
  { repo: 'react/react', formerly: 'facebook/react' },
  { repo: 'torvalds/linux' },
  { repo: 'microsoft/vscode' },
  { repo: 'mrdoob/three.js' },
  { repo: 'sveltejs/svelte' },
  { repo: 'BurntSushi/ripgrep' },
  { repo: 'jquery/jquery' },
  { repo: 'expressjs/express' },
  { repo: 'atom/atom' },
  { repo: 'angular/angular.js' },
  { repo: 'moment/moment' },
  { repo: 'request/request' },
  { repo: 'left-pad/left-pad' },
];
const repos = process.argv.length > 2 ? process.argv.slice(2) : STARS.map((star) => star.repo);
const out = new URL('../public/stars/', import.meta.url);
const cache = new URL('../.cache/', import.meta.url);
mkdirSync(out, { recursive: true });
mkdirSync(cache, { recursive: true });

const DAY = 24 * 3600 * 1000;
const isFresh = (file: URL) => existsSync(file) && Date.now() - statSync(file).mtimeMs < DAY;

const cachedFetch: typeof fetch = async (input, init) => {
  const file = new URL(
    `${String(input)
      .slice(29)
      .replace(/[^\w.-]/g, '~')}.json`,
    cache,
  );
  if (isFresh(file)) {
    const { link, body } = JSON.parse(readFileSync(file, 'utf8'));
    return new Response(body, { headers: link ? { link } : {} });
  }
  const response = await fetch(input, init);
  if (response.status !== 200) return response;
  const body = await response.text();
  const link = response.headers.get('link');
  writeFileSync(file, JSON.stringify({ link, body }));
  return new Response(body, { headers: link ? { link } : {} });
};

const token = process.env.GITHUB_TOKEN;
// One at a time: GitHub asks for it, and the statistics of Linux are heavy.
for (const repo of repos) {
  try {
    const raw = await fetchRepo(repo, { fetch: cachedFetch, ...(token && { token }) });
    const history = aggregate(raw, Math.floor(Date.now() / 1000));
    if (history.repo !== repo) console.warn(`${repo} is now called ${history.repo}`);
    writeFileSync(new URL(`${slugOf(repo)}.json`, out), JSON.stringify(history));
  } catch (error) {
    console.error(`${repo}: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}

const entries: AtlasEntry[] = STARS.flatMap((star) => {
  const file = new URL(`${slugOf(star.repo)}.json`, out);
  if (!existsSync(file)) return [];
  const life = buildLife(JSON.parse(readFileSync(file, 'utf8')) as History);
  const entry = { ...atlasEntry(life), ...star };
  console.log(
    entry.repo.padEnd(22),
    entry.stage.padEnd(16),
    `${life.history.totalCommits} commits`.padEnd(17),
    life.events.map((e) => e.title).join(', '),
  );
  return [entry];
});
writeFileSync(
  new URL('index.json', out),
  `[\n${entries.map((e) => JSON.stringify(e)).join(',\n')}\n]\n`,
);
