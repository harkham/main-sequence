import { describe, expect, it, vi } from 'vitest';
import {
  encodePath,
  fetchGalaxy,
  fetchTree,
  indexTree,
  parseOwner,
} from '../src/github/explore.ts';
import { type Body, mapLabels, mapLayout, NAMED, nameBeside } from '../src/ui/skyMap.ts';

describe('the galaxy', () => {
  it.each([
    'someone',
    '@someone',
    'https://github.com/someone/?tab=repositories',
    'github.com/someone',
  ])('accepts %s', (input) => {
    expect(parseOwner(input)).toBe('someone');
  });
  it.each(['someone/repo', 'https://github.com/someone/wrong', 'a b', '@', '../', '-user'])(
    'refuses %s',
    (input) => {
      expect(parseOwner(input)).toBeNull();
    },
  );

  it('uses the next link and keeps a single star for a repository that moved between pages', async () => {
    const repo = (name: string, stars: number) => ({
      full_name: `user/${name}`,
      name,
      stargazers_count: stars,
    });
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json([repo('x', 1)], { headers: { link: '<url>; rel="next"' } }),
      )
      .mockResolvedValueOnce(Response.json([repo('y', 3), repo('x', 2)]));
    const first = await fetchGalaxy('user', { fetch: request });
    expect(first.next).toBe(2);
    const second = await fetchGalaxy('user', { fetch: request }, first);
    expect(request.mock.calls[1]?.[0]).toContain('&page=2');
    expect(second.next).toBeNull();
    expect(second.items.map((item) => [item.name, item.stars])).toEqual([
      ['y', 3],
      ['x', 2],
    ]);
  });

  it('explains empty and missing profiles separately', async () => {
    await expect(
      fetchGalaxy('empty', { fetch: async () => Response.json([]) }),
    ).rejects.toMatchObject({ kind: 'empty' });
    await expect(
      fetchGalaxy('gone', { fetch: async () => new Response(null, { status: 404 }) }),
    ).rejects.toMatchObject({ kind: 'missing', message: expect.stringMatching(/account/) });
  });
});

describe('the code map', () => {
  it('adds up nested folders, zero byte files, dotted names and submodules in any order', () => {
    const tree = indexTree(
      'someone/project',
      '',
      [
        { path: 'src/ui/main.ts', type: 'blob', size: 1200 },
        { path: 'src/root.ts', type: 'blob', size: 100 },
        { path: 'src/ui', type: 'tree' },
        { path: 'src', type: 'tree' },
        { path: 'src/.keep', type: 'blob', size: 0 },
        { path: 'src/vendor', type: 'commit' },
      ],
      false,
    );
    expect(tree.folders.get('')).toEqual([{ name: 'src', kind: 'folder', size: 1300, files: 3 }]);
    expect(tree.folders.get('src')?.[0]).toMatchObject({ name: 'ui', size: 1200, files: 1 });
    expect(encodePath('src/a + #1.md')).toBe('src/a%20%2B%20%231.md');
  });

  it('discards an incomplete tree, then fetches just the requested subtree', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ tree: [{ path: 'partial', type: 'blob' }], truncated: true }),
      )
      .mockResolvedValueOnce(
        Response.json({ tree: [{ path: 'full', type: 'tree' }], truncated: false }),
      )
      .mockResolvedValueOnce(
        Response.json({ tree: [{ path: 'a.ts', type: 'blob', size: 220 }], truncated: false }),
      );
    const root = await fetchTree('a/b', '', { fetch: request });
    expect(root.shallow).toBe(true);
    expect(root.folders.get('')?.map((item) => item.name)).toEqual(['full']);
    expect(request.mock.calls[1]?.[0]).toBe('https://api.github.com/repos/a/b/git/trees/HEAD');
    const nested = await fetchTree('a/b', 'full', { fetch: request });
    expect(request.mock.calls[2]?.[0]).toContain('/HEAD%3Afull?recursive=1');
    expect(nested.folders.get('full')?.[0]).toMatchObject({ name: 'a.ts', size: 220 });
  });
});

describe('map layout', () => {
  it.each([
    [284, 260],
    [800, 540],
  ])('keeps the active name and all objects on a %i by %i map', (width, height) => {
    const entries: Body[] = Array.from({ length: 24 }, (_, i) => ({
      name: `a-very-long-folder-name-${i}`,
      kind: 'folder',
      size: 1e9,
      files: 500,
    }));
    const { bodies } = mapLayout(entries, width, height);
    expect(mapLayout(entries, width, height).bodies).toEqual(bodies);
    for (const { x, y, radius } of bodies) {
      expect(Math.min(x, y, width - x, height - y)).toBeGreaterThan(radius);
    }
    const labels = mapLabels(bodies, 23, width, height);
    expect(labels.has(23)).toBe(true);
    for (const label of labels.values()) {
      expect(label.x).toBeGreaterThanOrEqual(0);
      expect(label.y).toBeGreaterThanOrEqual(0);
      expect(label.x + label.width).toBeLessThanOrEqual(width);
      expect(label.y + label.height).toBeLessThanOrEqual(height);
    }
  });

  it('shows a whole account, and names a small star without moving the other names', () => {
    const items: Body[] = Array.from({ length: 209 }, (_, i) => ({
      kind: 'repo',
      name: `project-${i}`,
      repo: `a/project-${i}`,
      language: null,
      stars: Math.max(0, 40 - i),
      description: null,
      fork: false,
      archived: false,
      createdAt: null,
      pushedAt: null,
    }));
    const [width, height] = [900, 600];
    const { bodies } = mapLayout(items, width, height);
    expect(bodies).toHaveLength(209);
    for (const [i, { x, y, radius }] of bodies.entries()) {
      expect(Math.min(x, y, width - x, height - y)).toBeGreaterThan(radius);
      for (const other of bodies.slice(0, i))
        expect(Math.hypot(x - other.x, y - other.y)).toBeGreaterThan(8);
    }
    const names = mapLabels(bodies, 0, width, height, true);
    expect(names.size).toBe(NAMED);
    const more = nameBeside(names, bodies, 150, width, height);
    expect(more.size).toBe(NAMED + 1);
    for (const [i, label] of names) expect(more.get(i)).toBe(label);
  });
});
