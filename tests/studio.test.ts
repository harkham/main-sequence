import { describe, expect, it } from 'vitest';
import { buildLife, stateAt } from '../src/core/life.ts';
import {
  collisionResult,
  elapsed,
  envelope,
  FINISH,
  IMPACT,
  inspiral,
  orbit,
  outcome,
  pairAt,
  project,
  projectionStart,
  SEPARATION,
  summary,
  TOUCH,
  touchOf,
} from '../src/core/studio.ts';
import { WEEK } from '../src/core/types.ts';
import { demoStar } from '../src/github/demo.ts';
import { burst } from '../src/render/collision.ts';
import { impacts } from '../src/render/streams.ts';

// Two more commits than the recorded demo, which is still a cloud.
const star = { ...demoStar, commits: [6], totalCommits: 6 };
const young = buildLife(star);
const big = project(young, 120, 5);
describe('repository studio', () => {
  it('starts a projection at the recorded total, including unattributed commits', () => {
    const partial = buildLife({ ...star, totalCommits: 20 });
    const future = project(partial, 10, 1);
    expect(stateAt(future, projectionStart(partial, future)).commits).toBe(20);
    expect(stateAt(future, future.duration).commits).toBe(20 + 3640);
    expect(partial.history.commits).toEqual([6]);
    expect(future.dead).toBe(false);
  });
  it('keeps zero activity and a restart distinct', () => {
    expect(project(young, 0, 1).dead).toBe(true);
    expect(big.collapse).not.toBeNull();
    expect(project(buildLife({ ...star, archived: true }), 1, 3).dead).toBe(false);
  });
  it('never sends a black hole back through its original supernova', () => {
    const future = project(big, 20, 50);
    const start = stateAt(future, projectionStart(big, future));
    expect(start.phase).toBe('feeding');
    expect(start.commits).toBe(big.history.totalCommits);
    const dormant = project(young, 0, 1);
    expect(project(dormant, 0, 50)).toBe(dormant);
  });
  it('lights up a cloud in the future, but not when nothing more is written', () => {
    const cloud = buildLife(demoStar);
    expect(stateAt(cloud, cloud.duration).phase).toBe('nebula');
    expect(summary(cloud)).toMatchObject({ title: 'Not a star yet' });
    const future = project(cloud, 1, 1);
    expect(stateAt(future, projectionStart(cloud, future)).commits).toBe(4);
    expect(stateAt(future, future.duration).ignition).toBe(1);
    const silent = project(cloud, 0, 2);
    expect(stateAt(silent, silent.duration)).toMatchObject({ phase: 'nebula', commits: 4 });
    expect(summary(silent).title).toBe('It never lit up');
  });
  it('keeps the orbit barycentric up to contact', () => {
    for (const t of [0, 2, 5, 7.8, IMPACT, 10]) {
      const { left, right } = orbit(3, 120, 5, t, 1.7);
      expect(left * 3 + right * 120).toBeCloseTo(0);
      if (t >= IMPACT) expect(left - right).toBe(0);
    }
  });
  it('shows the contact from the chosen side, whenever the fall started', () => {
    for (const seconds of [0, 3.7, 12.9, 60]) {
      const { angle } = orbit(3, 5, seconds, TOUCH, 2, 0.3);
      expect(Math.sin(angle - 0.3)).toBeCloseTo(0);
      const torn = orbit(3, 120, seconds, TOUCH, 1.7, -2.3, 2 * Math.PI);
      expect(Math.cos(torn.angle + 2.3)).toBeCloseTo(1);
      // It takes over from the calm orbit without a jump, and never turns back.
      let before = orbit(3, 5, seconds, 0, 2, 0.3).angle;
      expect(before).toBeCloseTo(seconds * 0.42);
      for (let t = 0.1; t <= IMPACT; t += 0.1) {
        const { angle: now } = orbit(3, 5, seconds, t, 2, 0.3);
        expect(now).toBeGreaterThan(before);
        before = now;
      }
    }
    expect(elapsed(TOUCH) - elapsed(TOUCH - 0.1)).toBeLessThan(0.03);
  });
  it('turns two merging bodies faster and faster, without a pause before they meet', () => {
    for (const contact of [0.4, 1.2, 2.3, 3.2]) {
      for (const touch of [touchOf('Stellar merger'), touchOf('Kilonova')]) {
        const at = (t: number) => inspiral(3, 5, 12.9, t, contact, touch);
        expect(at(0).angle).toBeCloseTo(12.9 * 0.42);
        expect(at(0).separation).toBeCloseTo(SEPARATION);
        expect(at(touch).separation).toBeCloseTo(contact);
        expect(at(IMPACT).separation).toBe(0);
        const step = 0.05;
        let speed = 0;
        for (let t = step; t <= IMPACT; t += step) {
          const [before, now] = [at(t - step), at(t)];
          expect(now.angle - before.angle).toBeGreaterThan(speed - 1e-6);
          expect(now.separation).toBeLessThan(before.separation);
          expect(now.left * 3 + now.right * 5).toBeCloseTo(0);
          speed = now.angle - before.angle;
        }
        // At least ten times faster than the calm orbit.
        expect(speed / step).toBeGreaterThan(4.2);
      }
    }
  });
  it('joins two stars in one surface that keeps their sizes', () => {
    const far = envelope(1, 0.6, 40);
    expect(far.weights[0]).toBeCloseTo(1, 1);
    expect(far.weights[1]).toBeCloseTo(0.6, 1);
    expect(far.neck).toBeLessThan(1);
    const { contact } = far;
    expect(contact).toBeGreaterThan(1.6);
    expect(envelope(1, 0.6, contact).neck).toBeCloseTo(1, 4);
    expect(envelope(1, 0.6, contact * 0.8).neck).toBeGreaterThan(1);
    // Once they are one, the star holds at least the gas of both.
    const [a, b] = envelope(1, 0.6, 0).weights;
    expect((a + b) ** 3).toBeGreaterThan(1 + 0.6 ** 3);
    expect(a + b).toBeLessThan(1.6);
  });
  it('explodes only when there is matter to throw out, and thins with time', () => {
    const dead = buildLife({ ...star, archived: true });
    expect(burst(collisionResult(...pairAt(big, big, 1)).end, 1)).toBeNull();
    expect(burst(collisionResult(...pairAt(dead, big, 1)).end, 1)).toBeNull();
    expect(burst('Core collapse', 0)).toBeNull();
    let radius = 0;
    let thin = -1;
    for (const age of [0.1, 1, 2, 4, FINISH - IMPACT]) {
      const ball = burst('Core collapse', age);
      expect(ball?.radius).toBeGreaterThan(radius);
      expect(ball?.thin).toBeGreaterThanOrEqual(thin);
      radius = ball?.radius ?? 0;
      thin = ball?.thin ?? 0;
    }
    expect(thin).toBe(1);
  });
  it('synchronizes different durations and distinguishes tidal disruption from merger', () => {
    const dead = buildLife({ ...star, archived: true });
    const pair = pairAt(dead, big, 1);
    expect(pair[0].remnant).toBe('white-dwarf');
    expect(outcome(...pair)).toBe('Tidal disruption');
    expect(outcome(...pairAt(big, big, 1))).toBe('Black hole merger');
    expect(outcome(...pairAt(dead, big, 0))).toBe('Stellar merger');
  });
  it('counts completed inactive weeks only between active ones', () => {
    const h = {
      ...star,
      commits: [3, 0, 0, 0, 0, 3, 0],
      fetchedAt: demoStar.fetchedAt + 6 * WEEK,
    };
    expect(summary(buildLife(h)).lines[2]).toBe('Returned after 4 quiet weeks.');
  });
  it('bundles heavy activity reproducibly and skips empty weeks', () => {
    const queue = impacts(big);
    expect(impacts(big)).toEqual(queue);
    expect(queue.length).toBeLessThan(3000);
    expect(queue.every((m, i) => m.at >= (queue[i - 1]?.at ?? 0))).toBe(true);
    expect(impacts(young)).toHaveLength(6);
  });
});
