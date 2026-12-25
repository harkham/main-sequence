import { byImportance } from '../core/profile.ts';
import { type FetchOptions, githubRequest, ObservationError } from './client.ts';

export interface Project {
  kind: 'repo';
  name: string;
  repo: string;
  language: string | null;
  stars: number;
  description: string | null;
  fork: boolean;
  archived: boolean;
  createdAt: number | null;
  pushedAt: number | null;
}

export interface Galaxy {
  mode: 'galaxy';
  recorded?: string;
  target: string;
  items: Project[];
  next: number | null;
  /** Why GitHub stopped before the last page. */
  warning?: string;
}

export interface CodeItem {
  kind: 'folder' | 'file' | 'submodule';
  name: string;
  size: number;
  files: number;
}

export interface Directory {
  mode: 'map';
  target: string;
  path: string;
  items: CodeItem[];
  /** A non-recursive tree has no sizes or file counts for its folders. */
  shallow: boolean;
}

export type Profile = Omit<Galaxy, 'mode'> & { mode: 'profile' };
export type Exploration = Galaxy | Directory | Profile;

export function parseOwner(input: string): string | null {
  const match =
    /^(?:@|(?:https?:\/\/)?(?:www\.)?github\.com\/)?([a-z\d][a-z\d-]{0,38})\/?(?:[?#].*)?$/i.exec(
      input.trim(),
    );
  return match?.[1] ?? null;
}

interface PublicRepo {
  name: string;
  full_name: string;
  language: string | null;
  stargazers_count: number;
  description: string | null;
  archived: boolean;
  fork: boolean;
  created_at?: string;
  pushed_at?: string | null;
}

function timestamp(date?: string | null) {
  const at = Date.parse(date ?? '');
  return Number.isFinite(at) ? at : null;
}

/** One call per hundred stars. Only the star that is opened needs a commit history. */
export async function fetchGalaxy(
  owner: string,
  options: FetchOptions,
  previous?: Galaxy,
): Promise<Galaxy> {
  const page = previous?.next ?? 1;
  const response = await githubRequest(
    `/users/${owner}/repos?type=owner&per_page=100&sort=pushed&page=${page}`,
    owner,
    options,
  );
  const repos: PublicRepo[] = await response.json();
  const projects = new Map(previous?.items.map((item) => [item.repo, item]));
  for (const repo of repos) {
    projects.set(repo.full_name, {
      kind: 'repo',
      name: repo.name,
      repo: repo.full_name,
      stars: repo.stargazers_count,
      language: repo.language,
      description: repo.description,
      archived: repo.archived,
      createdAt: timestamp(repo.created_at),
      pushedAt: timestamp(repo.pushed_at),
      fork: repo.fork,
    });
  }
  if (!projects.size)
    throw new ObservationError('empty', `@${owner} has no public repositories yet.`);
  return {
    mode: 'galaxy',
    target: owner,
    items: [...projects.values()].sort(byImportance),
    next: response.headers.get('link')?.includes('rel="next"') ? page + 1 : null,
  };
}

interface GitEntry {
  path: string;
  type: 'blob' | 'tree' | 'commit';
  size?: number;
}

export interface Tree {
  target: string;
  folders: Map<string, CodeItem[]>;
  shallow: boolean;
}

/** Sum from the leaves up, including hidden files and empty blobs. Gitlinks are leaves. */
export function indexTree(repo: string, root: string, entries: GitEntry[], shallow: boolean): Tree {
  const folders = new Map<string, CodeItem[]>([[root, []]]);
  const totals = new Map<string, CodeItem>();
  for (const { path, type, size } of entries) {
    const split = path.lastIndexOf('/');
    const parent = split < 0 ? '' : path.slice(0, split);
    const key = joinPath(root, parent);
    const children = folders.get(key) ?? [];
    folders.set(key, children);
    const item: CodeItem = {
      name: path.slice(split + 1),
      kind: type === 'tree' ? 'folder' : type === 'blob' ? 'file' : 'submodule',
      size: size ?? 0,
      files: type === 'blob' ? 1 : 0,
    };
    children.push(item);
    if (type === 'tree' && !shallow) {
      const folder = joinPath(root, path);
      if (!folders.has(folder)) folders.set(folder, []);
      totals.set(folder, item);
    }
  }
  // Sorting by path length also works when a child arrived before its parent.
  const paths = [...folders.keys()].sort((a, b) => b.length - a.length);
  for (const path of paths) {
    const children = folders.get(path) ?? [];
    const folder = totals.get(path);
    if (folder) {
      for (const item of children) {
        folder.size += item.size;
        folder.files += item.files;
      }
    }
    children.sort(
      (a, b) =>
        Number(b.kind === 'folder') - Number(a.kind === 'folder') ||
        b.size - a.size ||
        a.name.localeCompare(b.name),
    );
  }
  return { target: repo, folders, shallow };
}

export const joinPath = (base: string, name: string) =>
  base && name ? `${base}/${name}` : base || name;
export const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export async function fetchTree(repo: string, path: string, options: FetchOptions): Promise<Tree> {
  const ref = path ? encodeURIComponent(`HEAD:${path}`) : 'HEAD';
  const base = `/repos/${repo}/git/trees/${ref}`;
  const read = async (recursive: boolean) => {
    const response = await githubRequest(base + (recursive ? '?recursive=1' : ''), repo, options);
    return response.json() as Promise<{ tree: GitEntry[]; truncated: boolean }>;
  };
  let result = await read(true);
  const shallow = result.truncated;
  // A truncated recursive answer can omit whole top-level folders. Ask again for
  // just this level and fetch subtrees only when the visitor opens them.
  if (shallow) result = await read(false);
  if (result.truncated)
    throw new ObservationError('network', 'This folder is too large for GitHub to list in full.');
  if (!result.tree.length)
    throw new ObservationError('empty', `No files found in ${joinPath(repo, path)}.`);
  return indexTree(repo, path, result.tree, shallow);
}
