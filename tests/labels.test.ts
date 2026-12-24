import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type Labelled, overlaps, placeLabels, placeNames } from '../src/ui/labels.ts';

const FRAME = { x: 0, y: 0, width: 900, height: 600 };

const star = fc.record({
  x: fc.integer({ min: 60, max: 800 }),
  y: fc.integer({ min: 40, max: 560 }),
  radius: fc.integer({ min: 4, max: 10 }),
  width: fc.integer({ min: 40, max: 130 }),
  height: fc.constantFrom(21, 38),
});

describe('the names in the atlas', () => {
  it('sit beside a lonely star, on its right', () => {
    const [label] = placeLabels(
      [{ x: 300, y: 300, radius: 6, width: 90, height: 38 }],
      [],
      [],
      FRAME,
    );
    expect(label).toMatchObject({ side: 'right', y: 281 });
  });

  it('move to the left of a star that touches the right edge', () => {
    const [label] = placeLabels(
      [{ x: 880, y: 300, radius: 6, width: 90, height: 38 }],
      [],
      [],
      FRAME,
    );
    expect(label?.side).toBe('left');
  });

  it('move out of the way of a track', () => {
    const track = [
      { x: 300, y: 300 },
      { x: 600, y: 300 },
    ];
    const [label] = placeLabels(
      [{ x: 300, y: 300, radius: 6, width: 90, height: 38 }],
      [track],
      [],
      FRAME,
    );
    if (!label) throw new Error('no label');
    expect(overlaps(label, { x: 310, y: 299, width: 290, height: 2 })).toBe(false);
  });

  it('do not send their line through another star', () => {
    const near = { x: 400, y: 300, radius: 6, width: 110, height: 38 };
    const far = { x: 416, y: 314, radius: 8, width: 110, height: 38 };
    const [label] = placeLabels([near, far], [], [], FRAME);
    if (!label) throw new Error('no label');
    // The way down on the right goes through the second star.
    expect(label.side === 'left' || label.y + label.height / 2 <= 300).toBe(true);
  });

  it('keep the order of their stars, so that lines do not cross', () => {
    const stars = [
      { x: 400, y: 280, radius: 6, width: 110, height: 38 },
      { x: 400, y: 290, radius: 6, width: 110, height: 38 },
      { x: 400, y: 300, radius: 6, width: 110, height: 38 },
    ];
    const [first, , last] = placeLabels(stars, [], [], FRAME);
    if (!first || !last) throw new Error('no label');
    if (first.side === last.side) expect(first.y).toBeLessThan(last.y);
  });

  it('never cover each other and never leave the frame', () => {
    fc.assert(
      fc.property(fc.array(star, { minLength: 1, maxLength: 14 }), (stars: Labelled[]) => {
        const labels = placeLabels(stars, [], [], FRAME);
        expect(labels).toHaveLength(stars.length);
        for (const [i, label] of labels.entries()) {
          expect(label.x).toBeGreaterThanOrEqual(0);
          expect(label.y).toBeGreaterThanOrEqual(0);
          expect(label.x + label.width).toBeLessThanOrEqual(FRAME.width);
          expect(label.y + label.height).toBeLessThanOrEqual(FRAME.height);
          for (const other of labels.slice(i + 1)) expect(overlaps(label, other)).toBe(false);
        }
      }),
    );
  });

  it('stay readable when a whole constellation sits on the same spot', () => {
    const crowd = Array.from({ length: 12 }, () => ({
      x: 450,
      y: 300,
      radius: 6,
      width: 110,
      height: 38,
    }));
    const labels = placeLabels(crowd, [], [], FRAME);
    const clashes = labels.flatMap((a, i) => labels.slice(i + 1).filter((b) => overlaps(a, b)));
    expect(clashes).toHaveLength(0);
  });
});

describe('the names of the planets', () => {
  const sky = { x: 0, y: 70, width: 1000, height: 500 };
  const at = (login: string, x: number, y: number, side: 'above' | 'below' | null = null) => ({
    login,
    x,
    y,
    size: 10,
    width: 80,
    side,
  });
  const sides = (names: ReturnType<typeof placeNames>) =>
    Object.fromEntries([...names].map(([login, { side }]) => [login, side]));

  it('names every planet in the open sky, on both sides of the star', () => {
    const names = placeNames(
      [at('ada', 300, 300), at('bob', 900, 300), at('eve', -5, 300)],
      sky,
      [],
    );
    expect(sides(names)).toEqual({ ada: 'above', bob: 'above' });
  });

  it('goes below a planet when a text is above it, and hides when both are taken', () => {
    const above = { x: 200, y: 260, width: 200, height: 25 };
    const below = { x: 200, y: 312, width: 200, height: 25 };
    expect(sides(placeNames([at('ada', 300, 300)], sky, [above]))).toEqual({ ada: 'below' });
    expect(placeNames([at('ada', 300, 300)], sky, [above, below]).size).toBe(0);
  });

  it('stays on the screen beside the edge', () => {
    expect(placeNames([at('ada', 990, 300)], sky, []).get('ada')?.x).toBe(920);
  });

  it('keeps the name that is already there when two planets cross', () => {
    const names = placeNames([at('ada', 700, 300), at('bob', 740, 305, 'above')], sky, []);
    expect(sides(names)).toEqual({ bob: 'above', ada: 'below' });
  });
});
