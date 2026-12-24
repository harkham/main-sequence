import type { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { profileStory } from '../src/core/profile.ts';
import type { Project } from '../src/github/explore.ts';
import { CLEARANCE, chart, DISC, FIELD_OF_VIEW, plotJourney } from '../src/render/journey.ts';
import { portraitOf } from '../src/render/portrait.ts';

const DAY = 86_400_000;

function film(count: number, owner = 'ada') {
  const story = profileStory(
    Array.from(
      { length: count },
      (_, i): Project => ({
        kind: 'repo',
        name: `r${i}`,
        repo: `${owner}/r${i}`,
        createdAt: i * 40 * DAY,
        pushedAt: i * 40 * DAY + ((i * 37) % 200) * DAY,
        archived: i % 5 === 3,
        fork: false,
        language: 'Rust',
        description: null,
        stars: i,
      }),
    ),
  );
  const { positions } = chart(story, owner);
  const stops = story.scenes.map(({ project }, i) => {
    const { range } = portraitOf(project, count * 40 * DAY, [1, 1, 1], i);
    return { range, position: positions.get(project.repo) as Vector3 };
  });
  return { story, positions, stops, poseAt: plotJourney(story, stops) };
}

describe('the route of the camera', () => {
  for (const [count, owner] of [
    [1, 'ada'],
    [2, 'ada'],
    [9, 'harkham'],
    [300, 'grace'],
  ] as const) {
    it(`never cuts, nor enters a star, with ${count} repositories`, () => {
      const { story, stops, poseAt } = film(count, owner);
      const step = 1 / 120;
      let previous = poseAt(0, 1.6);
      let turned = previous.target.clone().sub(previous.position).normalize();
      for (let time = step; time <= story.duration; time += step) {
        const pose = poseAt(time, 1.6);
        const away = pose.position.distanceTo(previous.position);
        const height = Math.max(20, pose.position.distanceTo(pose.target));
        const look = pose.target.clone().sub(pose.position).normalize();
        // Slower than a cut: a share of the distance to the subject, and an angle.
        expect(away / height, `jump at ${time}`).toBeLessThan(0.12);
        expect(look.angleTo(turned), `turn at ${time}`).toBeLessThan(0.035);
        expect(Math.abs(pose.fov - previous.fov), `zoom at ${time}`).toBeLessThan(1);
        expect(Math.abs(pose.roll - previous.roll), `roll at ${time}`).toBeLessThan(0.02);
        for (const { position } of stops)
          expect(pose.position.distanceTo(position), `inside at ${time}`).toBeGreaterThan(
            CLEARANCE * 0.95,
          );
        previous = pose;
        turned = look;
      }
    });
  }

  it('steps back until the rings of a star fit across the screen, without a jump', () => {
    const { story, stops } = film(9);
    const reach = 3.2;
    // Every other star has rings.
    const poseAt = plotJourney(
      story,
      stops.map((stop, i) => ({ ...stop, reach: i % 2 ? reach : 0 })),
    );
    for (const aspect of [0.46, 0.75, 1.6]) {
      const half = Math.tan((FIELD_OF_VIEW * Math.PI) / 360) * aspect;
      for (const [i, { time, leave }] of story.scenes.entries()) {
        const { position } = stops[i] as (typeof stops)[number];
        for (const at of [time, (time + leave) / 2, leave]) {
          const distance = poseAt(at, aspect).position.distanceTo(position);
          if (i % 2) expect(distance * half).toBeGreaterThan(reach * 0.999);
        }
      }
      let previous = poseAt(0, aspect);
      for (let time = 1 / 120; time <= story.duration; time += 1 / 120) {
        const pose = poseAt(time, aspect);
        const height = Math.max(20, pose.position.distanceTo(pose.target));
        expect(pose.position.distanceTo(previous.position) / height).toBeLessThan(0.12);
        previous = pose;
      }
    }
  });

  it('changes the star in detail only when neither is close', () => {
    const { story, stops, poseAt } = film(9);
    let active = 0;
    for (let time = 0; time < story.duration; time += 1 / 60) {
      const pose = poseAt(time, 1.6);
      if (pose.active === active) continue;
      for (const i of [active, pose.active])
        expect(pose.position.distanceTo(stops[i]?.position as Vector3)).toBeGreaterThan(35);
      active = pose.active;
    }
    expect(active).toBe(8);
  });

  it('keeps every repository inside the disc', () => {
    for (const position of film(300).positions.values())
      expect(Math.hypot(position.x, position.z)).toBeLessThan(DISC);
  });
});
