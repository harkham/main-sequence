import type { History } from '../core/types.ts';
import { type AtlasEntry, findEntry, slugOf } from './atlas.ts';
import { githubRequest, ObservationError, parseRepo } from './client.ts';
import { demo, demoStar } from './demo.ts';
import {
  type Directory,
  fetchGalaxy,
  type Galaxy,
  type Profile,
  type Project,
  type Tree,
} from './explore.ts';
import type { IngestJob, IngestMessage } from './ingest.worker.ts';
import { Preloader } from './preload.ts';
import { quotaInfo } from './quota.ts';
import { type Found, type Known, matches, NOTHING_FOUND, searchTerms, suggest } from './suggest.ts';

const previews = new Preloader();

const base = `${import.meta.env.BASE_URL}stars/`;
const CACHE_PREFIX = 'main-sequence:1:';
/** Commits only, without the releases: enough for a film, not for a visit. */
const SKETCH_PREFIX = 'main-sequence:sketch:1:';
const CACHE_SECONDS = 24 * 3600;

let atlas: Promise<AtlasEntry[]> | undefined;

export function loadAtlas(): Promise<AtlasEntry[]> {
  atlas ??= fetch(`${base}index.json`)
    .then((r) => (r.ok ? (r.json() as Promise<AtlasEntry[]>) : []))
    .catch(() => []);
  return atlas;
}

/** Recorded stars first, then the browser's cache, then GitHub. */
export async function loadHistory(repo: string, options: LoadOptions): Promise<History> {
  const entry = findEntry(await loadAtlas(), repo);
  options.signal.throwIfAborted();
  if (entry) {
    const response = await fetch(`${base}${slugOf(entry.repo)}.json`, {
      signal: options.signal,
    });
    if (response.ok) return (await response.json()) as History;
  }
  const cached = readCache(repo);
  if (cached) return cached;
  const prepared = await previews.take(repo, options.signal);
  previews.budget.check();
  const project = galaxy?.items.find((p) => p.repo.toLowerCase() === repo.toLowerCase());
  const known = project && describe(project);
  const result = await ingest({ type: 'history', repo, prepared, known }, options);
  if (result.type !== 'history') throw new Error('Expected a commit history.');
  writeCache(repo, result.history);
  return result.history;
}

const describe = (project: Project) => ({
  full_name: project.repo,
  language: project.language,
  stargazers_count: project.stars,
  archived: project.archived,
  description: project.description,
});

const savesData = () =>
  !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

/**
 * The commits of the repositories a film visits, one by one as they arrive. Some
 * may never come, when the quota is low or GitHub too slow: the film goes on.
 */
export async function loadFilm(
  projects: Project[],
  recorded: boolean,
  signal: AbortSignal,
  onHistory: (history: History) => void,
) {
  if (recorded) {
    onHistory(demoStar);
    const response = await fetch(`${import.meta.env.BASE_URL}demo/${demo.target}.json`, { signal });
    if (response.ok) for (const history of (await response.json()) as History[]) onHistory(history);
    return;
  }
  const atlas = await loadAtlas();
  let missing: Project[] = [];
  for (const project of projects) {
    const { repo } = project;
    const known = readCache(repo) ?? readCache(repo, SKETCH_PREFIX);
    if (signal.aborted) return;
    if (known) onHistory(known);
    else if (findEntry(atlas, repo)) onHistory(await loadHistory(repo, { signal }));
    else missing.push(project);
  }
  if (savesData()) return;
  for (const wait of [0, 4000]) {
    if (missing.length === 0) return;
    if (wait) await new Promise((done) => setTimeout(done, wait));
    const counting: Project[] = [];
    for (const project of missing) {
      if (signal.aborted) return;
      const { repo } = project;
      const preview = await previews.peek(repo);
      if (signal.aborted) return;
      if (preview.counting) counting.push(project);
      if (!preview.stats) continue;
      try {
        const known = describe(project);
        const result = await ingest(
          { type: 'sketch', repo, stats: preview.stats, known },
          { signal },
        );
        if (result.type !== 'history') continue;
        writeCache(repo, result.history, SKETCH_PREFIX);
        onHistory(result.history);
      } catch (error) {
        // An empty repository has no commits to show.
        if (!(error instanceof ObservationError)) throw error;
      }
    }
    missing = counting;
  }
}

export async function anticipate(repos: string[], signal: AbortSignal, automatic = false) {
  if (savesData()) return;
  const atlas = await loadAtlas();
  for (const repo of repos) {
    if (signal.aborted || document.hidden) return;
    if (!findEntry(atlas, repo) && !readCache(repo)) await previews.prepare(repo, automatic);
  }
}

interface LoadOptions {
  signal: AbortSignal;
  onReading?: (retryAt: number | null) => void;
}

// Keep the last account and tree in memory for trips between the two maps and a star.
let galaxy: Galaxy | undefined;
let root: Tree | undefined;
let subtree: Tree | undefined;

// Keep the last complete account across reloads, without growing storage on each search.
const ACCOUNT_KEY = 'main-sequence:account:1';
let savedAt = 0;
function cachedGalaxy(owner: string) {
  const match = (data?: Galaxy) => data?.target.toLowerCase() === owner.toLowerCase();
  if (galaxy && match(galaxy) && Date.now() - savedAt < CACHE_SECONDS * 1000) return galaxy;
  try {
    const data = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null');
    if (data && match(data.account) && Date.now() - data.at < CACHE_SECONDS * 1000) {
      savedAt = data.at;
      galaxy = data.account;
      return galaxy;
    }
  } catch {
    /* No persistent cache. */
  }
}

async function loadPage(
  owner: string,
  signal: AbortSignal,
  more: boolean,
  recorded = false,
): Promise<Galaxy> {
  const canPlayDemo = owner.toLowerCase() === demo.target;
  if (recorded && canPlayDemo) return demo;
  const previous = cachedGalaxy(owner);
  if (previous && (!more || !previous.next)) return previous;
  try {
    previews.budget.check();
    const result = await fetchGalaxy(
      owner,
      { signal, onHeaders: (headers) => previews.quota(headers) },
      previous,
    );
    signal.throwIfAborted();
    galaxy = result;
    savedAt = Date.now();
    if (!result.next && result.items.length <= 1000) {
      try {
        localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ account: result, at: savedAt }));
      } catch {
        /* The in-memory version is still available. */
      }
    }
    return result;
  } catch (error) {
    if (
      !previous &&
      canPlayDemo &&
      error instanceof ObservationError &&
      ['limited', 'network'].includes(error.kind)
    )
      return demo;
    throw error;
  }
}

interface AccountOptions {
  signal: AbortSignal;
  onPage: (count: number) => void;
  recorded?: boolean;
  /** Continue after the repositories that are already there. */
  more?: boolean;
}

/** Pages of a hundred repositories that a galaxy reads in one go. */
const PAGES = 10;

/** Reads the pages up to `last`. Keeps what is there if GitHub stops halfway. */
async function readPages(
  account: Galaxy,
  last: number,
  { signal, onPage }: AccountOptions,
): Promise<Galaxy> {
  let result = account;
  while (result.next && result.next <= last) {
    onPage(result.items.length);
    try {
      result = await loadPage(result.target, signal, true);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof ObservationError)) throw error;
      return { ...result, warning: error.message };
    }
  }
  return result;
}

/** Every public repository, a thousand at a time for the largest organizations. */
export async function loadGalaxy(owner: string, options: AccountOptions): Promise<Galaxy> {
  const { signal, more = false, recorded } = options;
  const account = await loadPage(owner, signal, more, recorded);
  const read = (account.next ?? 1) - 1;
  return readPages(account, Math.ceil(read / PAGES) * PAGES, options);
}

/** A film covers every public repository, however many there are. */
export async function loadProfile(owner: string, options: AccountOptions): Promise<Profile> {
  const account = await loadPage(owner, options.signal, false, options.recorded);
  return { ...(await readPages(account, Infinity, options)), mode: 'profile' };
}

export async function loadDirectory(
  repo: string,
  path: string,
  signal: AbortSignal,
): Promise<Directory> {
  const cached = [root, subtree].find((tree) => tree?.target === repo && tree.folders.has(path));
  let tree = cached;
  if (!tree) {
    previews.budget.check();
    const result = await ingest({ type: 'tree', repo, path }, { signal });
    if (result.type !== 'tree') throw new Error('Expected a repository tree.');
    signal.throwIfAborted();
    tree = result.tree;
    if (path) subtree = tree;
    else root = tree;
  }
  return {
    mode: 'map',
    target: repo,
    path,
    items: tree.folders.get(path) ?? [],
    shallow: tree.shallow,
  };
}

function ingest(
  job: IngestJob,
  { signal, onReading }: LoadOptions,
): Promise<Extract<IngestMessage, { type: 'tree' | 'history' }>> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./ingest.worker.ts', import.meta.url), {
      type: 'module',
    });
    const stop = () => {
      worker.terminate();
      reject(signal.reason);
    };
    const settle = () => {
      signal.removeEventListener('abort', stop);
      worker.terminate();
    };
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<IngestMessage>) => {
      if (data.type === 'quota') return previews.budget.update(data.info);
      if (data.type === 'reading') return onReading?.(data.retryAt);
      settle();
      if (data.type === 'failed') reject(new ObservationError(data.kind, data.message));
      else resolve(data);
    };
    worker.onerror = () => {
      settle();
      reject(new ObservationError('network', 'The data could not be read. Try again.'));
    };
    worker.postMessage(job);
  });
}

// Storage can be full or forbidden. The app works without it.
function readCache(repo: string, prefix = CACHE_PREFIX): History | null {
  try {
    const text = localStorage.getItem(prefix + slugOf(repo));
    const history = text ? (JSON.parse(text) as History) : null;
    const fresh = history && Date.now() / 1000 - history.fetchedAt < CACHE_SECONDS;
    return fresh ? history : null;
  } catch {
    return null;
  }
}

function writeCache(repo: string, history: History, prefix = CACHE_PREFIX) {
  try {
    localStorage.setItem(prefix + slugOf(repo), JSON.stringify(history));
  } catch {
    // Nothing to do: the next visit will ask GitHub again.
  }
}

/** Repositories that can be suggested without asking GitHub: the last ones opened,
 * the recorded stars, then the account that was visited. */
export async function loadKnown(): Promise<Known[]> {
  const recorded = (await loadAtlas()).map(({ repo, formerly, stage }) => ({
    repo,
    formerly,
    note: stage,
  }));
  return [...recentRepos(), ...recorded, ...(galaxy?.items ?? [])];
}

/** Reads the few fields it needs: a whole history would be slow to parse. */
function recentRepos(): Known[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(CACHE_PREFIX))
      .map((key) => {
        const text = localStorage.getItem(key) ?? '';
        return {
          repo: /"repo":"([^"]+)"/.exec(text)?.[1] ?? '',
          stars: Number(/"stars":(\d+)/.exec(text)?.[1] ?? 0),
          at: Number(/"fetchedAt":(\d+)/.exec(text)?.[1] ?? 0),
        };
      })
      .filter(({ repo }) => repo)
      .sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

/** The search has its own quota, ten requests a minute, apart from the one for the stars. */
let searchPaused = 0;
const searches = new Map<string, Found>();

/** What GitHub finds. Never fails: without an answer, the known repositories are still there. */
export async function searchGitHub(
  query: string,
  accounts: boolean,
  signal: AbortSignal,
): Promise<Found> {
  const terms = searchTerms(query);
  if (!terms || savesData()) return NOTHING_FOUND;
  const key = `${accounts}:${terms}`;
  const cached = searches.get(key);
  if (cached) return cached;
  if (Date.now() < searchPaused) return NOTHING_FOUND;
  const ask = async <T>(path: string): Promise<T[]> => {
    const response = await githubRequest(`/search/${path}`, query, {
      signal,
      onHeaders: (headers) => {
        const { remaining, reset, retryAt } = quotaInfo(headers);
        if (remaining === 0 || retryAt) searchPaused = Math.max(retryAt, reset || 0);
      },
    });
    return ((await response.json()) as { items?: T[] }).items ?? [];
  };
  const q = encodeURIComponent(terms);
  const [repos, owners] = await Promise.allSettled([
    ask<{ full_name: string; stargazers_count: number }>(
      `repositories?q=${q}&sort=stars&per_page=8`,
    ),
    accounts && !query.includes('/')
      ? ask<{ login: string }>(`users?q=${encodeURIComponent(query.trim())}&per_page=4`)
      : [],
  ]);
  const found: Found = {
    repos:
      repos.status === 'fulfilled'
        ? repos.value.map((r) => ({ repo: r.full_name, stars: r.stargazers_count }))
        : [],
    owners: owners.status === 'fulfilled' ? owners.value.map(({ login }) => login) : [],
  };
  if (repos.status === 'fulfilled' && owners.status === 'fulfilled') searches.set(key, found);
  return found;
}

/** The repository someone means: an address, or the first suggestion for a few words. */
export async function resolveRepo(input: string, signal: AbortSignal): Promise<string | null> {
  const exact = parseRepo(input);
  if (exact || !input.trim()) return exact;
  const known = await loadKnown();
  const near = matches(input, known).close[0];
  if (near) return near.repo;
  const found = await searchGitHub(input, false, signal);
  return suggest(input, known, found)[0]?.value ?? null;
}
