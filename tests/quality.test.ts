import { describe, expect, it } from 'vitest';
import { Quality } from '../src/render/quality.ts';

/** Draws for some seconds. `cost` is the time of a frame at full resolution. */
function draw(quality: Quality, cost: number, seconds: number, refresh = 1 / 60) {
  const values = [quality.value];
  for (let time = 0; time < seconds; ) {
    // Work grows with the number of pixels. A frame waits for the screen.
    const work = cost * quality.value ** 2;
    const delta = Math.ceil(work / refresh - 1e-6) * refresh || refresh;
    if (quality.observe(delta)) values.push(quality.value);
    time += delta;
  }
  return values;
}

describe('the resolution', () => {
  it('stays at its best while the picture is fluid', () => {
    expect(draw(new Quality(), 0.012, 60)).toEqual([1]);
  });

  it('goes down until a slow graphics card keeps up, and no further', () => {
    const quality = new Quality();
    draw(quality, 0.03, 20);
    expect(0.03 * quality.value ** 2).toBeLessThan(1 / 60);
    expect(quality.value).toBeGreaterThan(0.6);
    expect(draw(quality, 0.03, 60)).toHaveLength(1);
  });

  it('never goes under half, however slow the card', () => {
    const quality = new Quality();
    draw(quality, 0.2, 60);
    expect(quality.value).toBe(0.5);
  });

  it('comes back when the browser holds frames back to save the battery', () => {
    const quality = new Quality();
    const values = draw(quality, 0.01, 120, 1 / 30);
    expect(quality.value).toBe(1);
    // It tries again, less and less often.
    expect(values.length).toBeLessThan(16);
  });

  it('ignores the time spent in a hidden tab', () => {
    const quality = new Quality();
    for (let i = 0; i < 500; i++) expect(quality.observe(i % 3 ? 1 / 60 : 5)).toBe(false);
  });
});

it('recovers detail when the cloud clears, and remembers the cost of the gas', () => {
  const quality = new Quality();
  for (let i = 0; i < 200; i++) quality.observe(0.055 * quality.value ** 2, true);
  const reduced = quality.value;
  expect(reduced).toBeLessThan(1);
  expect(quality.observe(0.016, false)).toBe(true);
  expect(quality.value).toBe(1);
  expect(quality.observe(0.016, true)).toBe(true);
  expect(quality.value).toBe(reduced);
});
