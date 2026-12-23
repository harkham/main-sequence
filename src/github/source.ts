import type { History } from '../core/types.ts';
import { type AtlasEntry, findEntry, slugOf } from './atlas.ts';
import { ObservationError } from './client.ts';
import { demo } from './demo.ts';
import { type Directory, fetchGalaxy, type Galaxy, type Profile, type Tree } from './explore.ts';
import type { IngestJob, IngestMessage } from './ingest.worker.ts';
import { Preloader } from './preload.ts';

const previews = new Preloader();

const base = `${import.meta.env.BASE_URL}stars/`;
const CACHE_PREFIX = 'main-sequence:1:';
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
  const known = project && {
    full_name: project.repo,
    language: project.language,
    stargazers_count: project.stars,
    archived: project.archived,
    description: project.description,
  };
  const result = await ingest({ type: 'history', repo, prepared, known }, options);
  if (result.type !== 'history') throw new Error('Expected a commit history.');
  writeCache(repo, result.history);
  return result.history;
}

export async function anticipate(repos: string[], signal: AbortSignal, automatic = false) {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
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

export async function loadGalaxy(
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

/** A film covers every public repository, including pages beyond the first hundred. */
export async function loadProfile(
  owner: string,
  signal: AbortSignal,
  onPage: (count: number) => void,
  recorded = false,
): Promise<Profile> {
  let account = await loadGalaxy(owner, signal, false, recorded);
  while (account.next) {
    onPage(account.items.length);
    try {
      account = await loadGalaxy(owner, signal, true);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof ObservationError)) throw error;
      return { ...account, mode: 'profile', warning: error.message };
    }
  }
  return { ...account, mode: 'profile' };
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
function readCache(repo: string): History | null {
  try {
    const text = localStorage.getItem(CACHE_PREFIX + slugOf(repo));
    const history = text ? (JSON.parse(text) as History) : null;
    const fresh = history && Date.now() / 1000 - history.fetchedAt < CACHE_SECONDS;
    return fresh ? history : null;
  } catch {
    return null;
  }
}

function writeCache(repo: string, history: History) {
  try {
    localStorage.setItem(CACHE_PREFIX + slugOf(repo), JSON.stringify(history));
  } catch {
    // Nothing to do: the next visit will ask GitHub again.
  }
}
