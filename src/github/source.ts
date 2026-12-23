import type { History } from '../core/types.ts';
import { type AtlasEntry, findEntry, slugOf } from './atlas.ts';
import { ObservationError } from './client.ts';
import type { IngestMessage } from './ingest.worker.ts';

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
export async function loadHistory(
  repo: string,
  options: { signal: AbortSignal; onPreparing: () => void },
): Promise<History> {
  const known = findEntry(await loadAtlas(), repo);
  if (known) {
    const response = await fetch(`${base}${slugOf(known.repo)}.json`, {
      signal: options.signal,
    });
    if (response.ok) return (await response.json()) as History;
  }
  const cached = readCache(repo);
  if (cached) return cached;
  const history = await ingest(repo, options);
  writeCache(repo, history);
  return history;
}

function ingest(
  repo: string,
  { signal, onPreparing }: { signal: AbortSignal; onPreparing: () => void },
): Promise<History> {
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
      if (data.type === 'preparing') return onPreparing();
      settle();
      if (data.type === 'done') resolve(data.history);
      else reject(new ObservationError(data.kind, data.message));
    };
    worker.onerror = () => {
      settle();
      reject(new ObservationError('network', 'The data could not be read. Try again.'));
    };
    worker.postMessage(repo);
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
