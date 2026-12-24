import { parseRepo } from './client.ts';

/** A repository that can be suggested. */
export interface Known {
  repo: string;
  /** The name that people still type. */
  formerly?: string | undefined;
  note?: string | undefined;
  stars?: number | undefined;
}

/** What GitHub answers to a search. */
export interface Found {
  repos: Known[];
  owners: string[];
}

export interface Suggestion {
  kind: 'repo' | 'owner';
  /** What to write in the field: owner/name, or a login. */
  value: string;
  note?: string | undefined;
  stars?: number | undefined;
}

export const NOTHING_FOUND: Found = { repos: [], owners: [] };
const LIMIT = 8;

/** "threejs" finds three.js, and "leftpad" finds left-pad. */
const plain = (text: string) => text.toLowerCase().replace(/[-_.]/g, '');

/** From 0, the same name, to 5. Null when it has nothing to do with it. */
function closeness(word: string, name: string, owner: string): number | null {
  const needle = plain(word);
  const whole = plain(name);
  if (!needle) return null;
  if (whole === needle) return 0;
  if (whole.startsWith(needle)) return 1;
  const parts = name.toLowerCase().split(/[-_.]/);
  if (parts.some((part) => part.startsWith(needle))) return 2;
  if (plain(owner).startsWith(needle)) return 3;
  if (whole.includes(needle)) return 4;
  // Letters in the right order: "vscd" for vscode.
  if (needle.length < 3 || whole[0] !== needle[0]) return null;
  let at = 0;
  for (const letter of whole) if (letter === needle[at]) at++;
  return at === needle.length ? 5 : null;
}

function distance(query: string, repo: string): number | null {
  const [owner = '', name = ''] = repo.split('/');
  const slash = query.indexOf('/');
  if (slash >= 0) {
    const [before, after] = [query.slice(0, slash).trim(), query.slice(slash + 1).trim()];
    if (!plain(owner).startsWith(plain(before))) return null;
    return after ? closeness(after, name, '') : 0;
  }
  let total = 0;
  for (const word of query.split(/\s+/)) {
    const d = closeness(word, name, owner);
    if (d === null) return null;
    total = Math.max(total, d);
  }
  return total;
}

/** An address becomes owner/name, so that pasting one also finds something. */
const clean = (query: string) =>
  (/github\.com/i.test(query) && parseRepo(query)) || query.trim().replace(/^@/, '');

/** The known repositories that answer a search, the closest first. */
export function matches(query: string, known: readonly Known[]) {
  const text = clean(query);
  const ranked = known
    .map((item) => {
      const distances = [item.repo, item.formerly]
        .map((name) => (name ? distance(text, name) : null))
        .filter((d) => d !== null);
      return { item, rank: distances.length ? Math.min(...distances) : null };
    })
    .filter((r): r is { item: Known; rank: number } => r.rank !== null)
    .sort((a, b) => a.rank - b.rank);
  const pick = (loose: boolean) =>
    ranked.filter(({ rank }) => rank > 4 === loose).map(({ item }) => item);
  return { close: pick(false), loose: pick(true) };
}

/** The list under a field. An empty search shows everything there is to try. */
export function suggest(
  query: string,
  known: readonly Known[],
  found: Found = NOTHING_FOUND,
  exclude?: string,
): Suggestion[] {
  const text = clean(query);
  const { close, loose } = text ? matches(text, known) : { close: known, loose: [] };
  const seen = new Set(exclude ? [exclude.toLowerCase()] : []);
  const repos = [...close, ...found.repos, ...loose]
    .filter(({ repo }) => {
      const key = repo.toLowerCase();
      return !seen.has(key) && seen.add(key);
    })
    .map(({ repo, note, stars }): Suggestion => ({ kind: 'repo', value: repo, note, stars }));
  if (!text) return repos;
  const owners = found.owners.map((value): Suggestion => ({ kind: 'owner', value }));
  const same = owners.filter(({ value }) => value.toLowerCase() === text.toLowerCase());
  const others = owners.filter((owner) => !same.includes(owner)).slice(0, 2);
  // Accounts keep their places, even when many repositories share the name.
  const room = LIMIT - same.length - others.length;
  return [...same, ...repos.slice(0, room), ...others];
}

/** The same search for GitHub, or null if it is too short to be worth a request. */
export function searchTerms(query: string): string | null {
  const text = clean(query);
  const slash = text.indexOf('/');
  if (slash > 0) {
    const owner = text.slice(0, slash).trim();
    const name = text.slice(slash + 1).trim();
    if (!/^[\w-]+$/.test(owner)) return null;
    return name ? `${name} in:name user:${owner}` : `user:${owner}`;
  }
  if (text.length < 2) return null;
  // Several words can come from the description: "visual studio code" is microsoft/vscode.
  return /\s/.test(text) ? text : `${text} in:name`;
}
