import type { ContributorStats, RawRepo, ReleaseResponse, RepoResponse } from './aggregate.ts';

export type FailureKind = 'invalid' | 'missing' | 'limited' | 'preparing' | 'empty' | 'network';

/** Errors carry what went wrong and what to do about it. */
export class ObservationError extends Error {
  readonly kind: FailureKind;
  constructor(kind: FailureKind, message: string) {
    super(message);
    this.name = 'ObservationError';
    this.kind = kind;
  }
}

/** Accepts owner/name, a GitHub URL, or a git remote. */
export function parseRepo(input: string): string | null {
  const cleaned = input
    .trim()
    .replace(/^(?:git@github\.com:|(?:https?:\/\/)?(?:www\.)?github\.com\/)/i, '')
    .replace(/[?#].*$/, '');
  const match = /^([a-z\d][a-z\d_-]{0,38})\/([\w.-]{1,100})(?:\/.*)?$/i.exec(cleaned);
  if (!match) return null;
  const name = match[2]?.replace(/\.git$/i, '');
  return name && !/^\.+$/.test(name) ? `${match[1]}/${name}` : null;
}

export interface FetchOptions {
  fetch?: typeof fetch;
  token?: string;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  onPreparing?: (delay: number) => void;
  onReading?: () => void;
  onHeaders?: (headers: Headers) => void;
}

const API = 'https://api.github.com';
/** GitHub computes statistics on demand, and answers 202 until they are ready. */
const RETRY_DELAYS = [1500, 2500, 4000, 6000, 8000, 10_000];

export async function githubRequest(path: string, target: string, options: FetchOptions) {
  const request = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await request(`${API}${path}`, {
      ...(options.signal && { signal: options.signal }),
      headers: {
        accept: 'application/vnd.github+json',
        ...(options.token && { authorization: `Bearer ${options.token}` }),
      },
    });
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw new ObservationError(
      'network',
      'GitHub cannot be reached. Check your connection, then try again.',
    );
  }
  options.onHeaders?.(response.headers);
  if (response.ok) return response;
  throw failure(target, response);
}

export async function fetchRepo(
  repo: string,
  options: FetchOptions = {},
  prepared?: Blob | null,
  known?: RepoResponse,
): Promise<RawRepo> {
  const { sleep = (ms) => new Promise((done) => setTimeout(done, ms)) } = options;

  let name = repo;
  const get = (path: string) => githubRequest(`/repos/${name}${path}`, repo, options);

  // Ask for the repository first: if it does not exist, one request is enough.
  const info = known ?? ((await (await get('')).json()) as RepoResponse);
  // Repositories get renamed. The old name costs one more request each time.
  name = info.full_name;
  options.onReading?.();

  const stats = async (): Promise<ContributorStats[]> => {
    for (const delay of [0, ...RETRY_DELAYS]) {
      if (delay > 0) {
        options.onPreparing?.(delay);
        await sleep(delay);
      }
      const response =
        prepared && delay === 0 && name.toLowerCase() === repo.toLowerCase()
          ? new Response(prepared)
          : await get('/stats/contributors');
      if (response.status === 204) break;
      if (response.status === 200) {
        const body: unknown = await response.json();
        if (Array.isArray(body) && body.length > 0) return body as ContributorStats[];
        break;
      }
      if (delay === RETRY_DELAYS.at(-1)) {
        throw new ObservationError(
          'preparing',
          `GitHub is still counting the commits of ${repo}. Try again in a minute.`,
        );
      }
    }
    throw new ObservationError('empty', `${repo} has no commits yet, so there is no star to see.`);
  };

  const [languages, releases, totalCommits, contributorStats] = await Promise.all([
    get('/languages').then((r) => r.json() as Promise<Record<string, number>>),
    get('/releases?per_page=100').then((r) => r.json() as Promise<ReleaseResponse[]>),
    countCommits(get),
    stats(),
  ]);
  return {
    repo: info,
    languages,
    releases,
    totalCommits,
    stats: contributorStats,
  };
}

/** One commit per page: the number of the last page is the number of commits. */
async function countCommits(get: (path: string) => Promise<Response>): Promise<number | null> {
  try {
    const link = (await get('/commits?per_page=1')).headers.get('link') ?? '';
    const last = /[?&]page=(\d+)>; rel="last"/.exec(link)?.[1];
    return last ? Number(last) : null;
  } catch (error) {
    // 409 on an empty repository: the statistics endpoint explains it better.
    if (error instanceof ObservationError && error.kind === 'network') return null;
    throw error;
  }
}

function failure(repo: string, response: Response): ObservationError {
  if (response.status === 404 || response.status === 451) {
    if (!repo.includes('/')) {
      return new ObservationError('missing', `GitHub has no public account named ${repo}.`);
    }
    return new ObservationError(
      'missing',
      `GitHub has no public repository named ${repo}. Check the spelling, or pick another one.`,
    );
  }
  // A 403 can mean anything. These two headers tell a spent quota apart.
  const spent = response.headers.get('x-ratelimit-remaining') === '0';
  if (response.status === 429 || spent || response.headers.has('retry-after')) {
    const reset = Number(response.headers.get('x-ratelimit-reset'));
    const minutes = Math.ceil((reset * 1000 - Date.now()) / 60_000);
    return new ObservationError(
      'limited',
      spent && minutes > 0
        ? `This network has used GitHub’s 60 anonymous requests for the hour. Try again in ${minutes} min, or open a star from the atlas.`
        : 'GitHub asks to slow down. Try again in a minute, or open a star from the atlas.',
    );
  }
  if (response.status === 409) {
    return new ObservationError('empty', `${repo} has no commits yet, so there is no star to see.`);
  }
  return new ObservationError(
    'network',
    `GitHub answered with an error (${response.status}). Try again in a moment.`,
  );
}
