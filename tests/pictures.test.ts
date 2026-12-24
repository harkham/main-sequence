import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderCard } from '../src/core/card.ts';
import { BIRTH, buildLife, stateAt, timeOfWeek } from '../src/core/life.ts';
import { spectrum, yearTicks } from '../src/core/spectrum.ts';
import { type AtlasEntry, atlasEntry, findEntry, slugOf } from '../src/github/atlas.ts';
import { cameraDistance, gasAt, swarmAround } from '../src/render/direction.ts';
import { noiseData } from '../src/render/noise.ts';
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

  it('cannot be used to inject markup', () => {
    const svg = renderCard(buildLife(history([1], { repo: 'a/<script>"\'&' })));
    expect(svg).not.toContain('<script');
  });
});

describe('art direction', () => {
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
