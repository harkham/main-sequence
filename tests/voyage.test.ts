import { describe, expect, it } from 'vitest';
import { starCentre } from '../src/render/direction.ts';
import { camera, project } from '../src/render/voyage.ts';
import { Flight } from '../src/ui/flight.ts';

describe('the flight camera', () => {
  const origin = { x: 122, y: 89 };
  const star = { x: 0, y: 0, z: 0 };

  it.each([
    [1280, 720],
    [375, 812],
  ])('tracks the clicked star into the WebGL frame at %i × %i', (width, height) => {
    const target = starCentre(width, height);
    const screen = { x: 0, y: 0 };
    const start = project(camera(0, origin, target, width, height, 0), star, screen);
    expect(screen).toEqual(origin);
    const end = project(camera(1, origin, target, width, height, 3), star, screen);
    expect(screen.x).toBeCloseTo(target.x);
    expect(screen.y).toBeCloseTo(target.y);
    expect(end).toBeGreaterThan(start);
  });

  it('magnifies nearby stars faster and clips stars after passing them', () => {
    const eye = camera(0, origin, origin, 800, 400, 0);
    const screen = { x: 0, y: 0 };
    const near = project(eye, { x: 1, y: 0, z: eye.distance / 2 }, screen);
    const far = project(eye, { x: 1, y: 0, z: 0 }, screen);
    expect(near).toBeCloseTo(2 * far);
    expect(project(eye, { x: 1, y: 0, z: eye.distance + 1 }, screen)).toBe(0);
  });
});

describe('flight and loading', () => {
  it('covers the old view, holds until the data and the first frame arrive, then docks', async () => {
    const flight = new Flight('a/b', 'repo', false, new AbortController().signal);
    flight.advance(0.7, true, true);
    await flight.covered;
    expect(flight.advance(20, true, true)).toBeLessThan(0.7);
    expect(flight.advance(1, false, true)).toBeLessThan(0.7);
    flight.rendered = true;
    expect(flight.advance(1, false, true)).toBe(1);
    expect(flight.approach).toBe(1);
  });

  it('releases the router if another navigation interrupts the flight before take-off', async () => {
    const controller = new AbortController();
    const flight = new Flight('a/b', 'map', true, controller.signal);
    controller.abort();
    await flight.covered;
  });
});
