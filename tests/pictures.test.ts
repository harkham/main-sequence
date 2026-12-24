import { readFileSync } from 'node:fs';
import { Points, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { renderCard } from '../src/core/card.ts';
import { BIRTH, buildLife, stateAt, timeOfWeek } from '../src/core/life.ts';
import { spectrum, yearTicks } from '../src/core/spectrum.ts';
import { type AtlasEntry, atlasEntry, findEntry, slugOf } from '../src/github/atlas.ts';
import { cameraDistance, gasAt, swarmAround } from '../src/render/direction.ts';
import { noiseData } from '../src/render/noise.ts';
import { Streams } from '../src/render/streams.ts';
import { history, recorded, weeks } from './histories.ts';

describe('spectrum', () => {
  it('is made of displayable colours', () => {
    for (const h of recorded) {
      const colors = spectrum(buildLife(h, { stopNow: true }), 300);
      expect(colors).toHaveLength(900);
      expect(colors.every((c) => c >= 0 && c <= 1)).toBe(true);
    }
  });

  it('has a bright line where commits are', () => {
    const commits = weeks(100, 2);
    commits[50] = 80;
    const life = buildLife(history(commits));
    const columns = 400;
    const colors = spectrum(life, columns);
    const power = (x: number) => Math.max(...colors.slice(x * 3, x * 3 + 3));
    const line = Math.floor(((timeOfWeek(life, 50) + 0.1) / life.duration) * columns);
    expect(power(line)).toBeGreaterThan(power(line + 20) * 2);
  });

  it('does not crowd its years', () => {
    for (const h of recorded) {
      const ticks = yearTicks(buildLife(h), 8);
      expect(ticks.length).toBeLessThanOrEqual(9);
      expect(ticks.every((t) => t.at >= BIRTH)).toBe(true);
    }
  });
});

describe('card', () => {
  it('names the star and what became of it', () => {
    const svg = renderCard(buildLife(history(weeks(100, 10), { archived: true })));
    expect(svg).toMatch(/^<svg [^>]+aria-label="someone\/something is a white dwarf"/);
    expect(svg).toContain('1,000 commits');
    expect(svg).not.toMatch(/NaN|undefined/);
  });

  it('does not bury a project that still gets commits', () => {
    const living = history(weeks(100, 100));
    expect(renderCard(buildLife(living))).not.toMatch(/pulsar/i);
    const svg = renderCard(buildLife(living, { stopNow: true }));
    expect(svg).toContain('would become a pulsar if every commit stopped"');
    expect(svg).toContain('>Pulsar, if every commit stopped<');
  });

  it('tells a black hole that feeds from one that nobody feeds', () => {
    const living = history(weeks(100, 500));
    expect(renderCard(buildLife(living))).toContain('>Black hole, still growing<');
    expect(renderCard(buildLife({ ...living, archived: true }))).toContain('>Dormant black hole<');
  });

  it('draws the GitHub stars, one dot each and then in rings, but none after a supernova', () => {
    const card = (stars: number, pace = 10) =>
      renderCard(buildLife(history(weeks(100, pace), { stars })));
    const dots = (svg: string) => svg.match(/h0/g)?.length ?? 0;
    expect(dots(card(0))).toBe(0);
    expect(card(0)).not.toContain('GitHub star');
    expect(dots(card(1))).toBe(1);
    expect(card(1)).toContain('1 GitHub star<');
    expect(dots(card(60))).toBe(60);
    expect(card(60)).not.toContain('stroke-dasharray');
    expect(dots(card(90_352))).toBe(100);
    expect(card(90_352)).toContain('stroke-dasharray');
    expect(card(90_352, 500)).not.toContain('stroke-dasharray');
    const pulsar = buildLife(history(weeks(100, 100), { stars: 90_352 }), { stopNow: true });
    expect(renderCard(pulsar)).toContain('>Pulsar');
    expect(renderCard(pulsar)).not.toMatch(/stroke-dasharray|h0/);
  });

  it('draws a cloud when there are too few commits', () => {
    const svg = renderCard(buildLife(history([3], { stars: 0 })));
    expect(svg).toContain('is a dust cloud"');
    expect(svg).not.toContain('url(#s)"/>');
    expect(svg.match(/h0/g)).toHaveLength(150 + 3);
  });

  it('cannot be used to inject markup', () => {
    const svg = renderCard(buildLife(history([1], { repo: 'a/<script>"\'&' })));
    expect(svg).not.toContain('<script');
  });
});

describe('art direction', () => {
  it('draws the dust into a core, leaves some in orbit and retraces the same paths', () => {
    const life = buildLife(history([5]));
    const streams = new Streams();
    streams.load(life);
    const grains = streams.group.children.find((part) => part instanceof Points);
    if (!grains) throw new Error('Missing dust');
    const positions = (time: number) => {
      streams.update(life, stateAt(life, time), [], new Vector3(0, 0, 10), 0);
      const { geometry } = grains;
      return geometry.getAttribute('position').array.slice(0, 3 * geometry.drawRange.count);
    };
    const start = positions(0);
    const falling = positions(1.7);
    const orbit = positions(BIRTH);
    expect(orbit.length).toBeGreaterThan(0);
    expect(orbit.length).toBeLessThan(falling.length);
    const spread = (xyz: typeof start) => Math.hypot(...xyz) / Math.sqrt(xyz.length);
    expect(spread(falling)).toBeLessThan(spread(start) * 0.6);
    expect(positions(BIRTH + 1)).toHaveLength(0);
    expect(positions(1.7)).toEqual(falling);
    streams.dispose();
  });

  it('keeps every commit of a small project in sight, until the fifth pulls them all in', () => {
    const brightest = (commits: number[], time: number) => {
      const life = buildLife(history(commits));
      const streams = new Streams();
      streams.load(life);
      const grains = streams.group.children.find((part) => part instanceof Points);
      if (!grains) throw new Error('Missing dust');
      const at = (life.light?.at ?? 0) + time;
      streams.update(life, stateAt(life, at), [], new Vector3(0, 0, 10), 3);
      const { geometry } = grains;
      const { array } = geometry.getAttribute('heat');
      let commitsInSight = 0;
      for (let i = 0; i < geometry.drawRange.count; i++) {
        if ((array[2 * i] ?? 0) > 0.95 && (array[2 * i + 1] ?? 0) > 2.7) commitsInSight++;
      }
      const total = geometry.drawRange.count;
      streams.dispose();
      return { commitsInSight, total };
    };
    const one = brightest([1], 41);
    const four = brightest([1, 1, 1, 1], 41);
    expect(one.commitsInSight).toBe(1);
    expect(four.commitsInSight).toBe(4);
    expect(four.total).toBeGreaterThan(1.5 * one.total);
    expect(brightest([1, 1, 1, 1, 1, 0, 0], 0.98).commitsInSight).toBe(0);
    // The fifth one came this very week: the star lights up on the last frame.
    expect(brightest([1, ...weeks(400, 0), 4], 41).commitsInSight).toBe(0);
  });

  it('gives finite numbers at any time', () => {
    for (const h of recorded) {
      const life = buildLife(h, { stopNow: true });
      for (let time = 0; time <= life.duration; time += 0.2) {
        const state = stateAt(life, time);
        expect(cameraDistance(state)).toBeGreaterThan(5);
        for (const value of Object.values(gasAt(state, [1, 0.5, 0.2]) ?? {}).flat()) {
          expect(Number.isFinite(value)).toBe(true);
        }
      }
    }
  });

  it('keeps the GitHub stars until a supernova blows them away', () => {
    for (const h of recorded) {
      const life = buildLife(h, { stopNow: true });
      const before = swarmAround(stateAt(life, BIRTH + 1), 1);
      expect(before).toEqual({ radius: 1, left: 1 });
      const { left, radius } = swarmAround(stateAt(life, life.duration), 0);
      expect(left).toBe(life.fate === 'white-dwarf' ? 1 : 0);
      if (left) expect(radius).toBeLessThan(0.5);
    }
  });

  it('has noise that uses its whole range', () => {
    const data = noiseData();
    // Red holds one octave of noise, blue holds two.
    for (const channel of [0, 2]) {
      const values = data.filter((_, i) => i % 4 === channel);
      const mean = values.reduce((sum, n) => sum + n, 0) / values.length;
      expect(mean).toBeGreaterThan(115);
      expect(mean).toBeLessThan(140);
      expect(Math.min(...values.slice(0, 50_000))).toBeLessThan(60);
    }
  });
});

describe('atlas', () => {
  const index = JSON.parse(
    readFileSync(new URL('../public/stars/index.json', import.meta.url), 'utf8'),
  ) as AtlasEntry[];

  it('is up to date with the simulation. If not, run pnpm snapshot', () => {
    for (const entry of index) {
      const h = recorded.find((r) => slugOf(r.repo) === slugOf(entry.repo));
      expect(h, entry.repo).toBeDefined();
      if (h) expect(entry).toMatchObject(atlasEntry(buildLife(h)));
    }
  });

  it('finds a star by its name, in any case, and by its former name', () => {
    const star = { ...(index[0] as AtlasEntry), repo: 'New/Name', formerly: 'old/name' };
    expect(findEntry([star], 'new/name')).toBe(star);
    expect(findEntry([star], 'Old/Name')).toBe(star);
    expect(findEntry([star], 'other/name')).toBeUndefined();
  });
});
