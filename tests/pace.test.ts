import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BIRTH, BURN, buildLife, EPILOGUE, type Life } from '../src/core/life.ts';
import { FASTEST, paceAt } from '../src/core/pace.ts';
import { type History, WEEK } from '../src/core/types.ts';
import { demoStar } from '../src/github/demo.ts';

const recorded = (name: string) =>
  buildLife(
    JSON.parse(readFileSync(new URL(`../public/stars/${name}.json`, import.meta.url), 'utf8')),
  );
const young = (commits: number[], weeks: number): History => ({
  ...demoStar,
  commits,
  additions: commits.map(() => 0),
  deletions: commits.map(() => 0),
  totalCommits: commits.reduce((sum, c) => sum + c, 0),
  fetchedAt: demoStar.startWeek + weeks * WEEK,
});

/** Seconds a visitor waits, at 60 frames a second. */
function watch(life: Life) {
  let time = 0;
  let frames = 0;
  while (time < life.duration && frames < 1e5) {
    time += paceAt(life, time) / 60;
    frames++;
  }
  return frames / 60;
}

describe('the speed of playback', () => {
  it('shortens a project that went quiet after three weeks', () => {
    expect(watch(buildLife(young([60, 64, 15], 26)))).toBeLessThan(28);
  });

  it('leaves a project that never stopped alone', () => {
    expect(watch(recorded('microsoft__vscode'))).toBeGreaterThan((BIRTH + BURN) * 0.9);
  });

  it('gives a supernova its time, however recent', () => {
    const recent = buildLife(young(Array(82).fill(500), 82));
    const { at } = recent.collapse ?? { at: 0 };
    expect(at).toBeGreaterThan(BIRTH + BURN - 3);
    let time = at;
    let frames = 0;
    while (time < recent.duration) {
      time += paceAt(recent, time) / 60;
      frames++;
    }
    expect(frames / 60).toBeGreaterThan(8.5);
  });

  it('plays the birth, the ending and every event at normal speed', () => {
    for (const name of ['atom__atom', 'left-pad__left-pad', 'request__request']) {
      const life = recorded(name);
      expect(life.duration).toBe(BIRTH + BURN + EPILOGUE);
      for (const at of [0, BIRTH / 2, BIRTH + BURN + 0.1, life.duration - 1])
        expect(paceAt(life, at)).toBe(1);
      for (const { at } of life.events) {
        expect(paceAt(life, at)).toBe(1);
        expect(paceAt(life, at + 2)).toBe(1);
      }
      for (let time = 0; time < life.duration; time += 0.05) {
        const pace = paceAt(life, time);
        expect(pace).toBeGreaterThanOrEqual(1);
        expect(pace).toBeLessThanOrEqual(FASTEST);
      }
    }
  });
});
