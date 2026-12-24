export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  width: number;
  height: number;
}

export interface Label extends Box {
  side: 'left' | 'right';
}

export interface Labelled extends Point {
  /** Radius of the disc. */
  radius: number;
  /** Room that the text needs. */
  width: number;
  height: number;
}

const GAP = 9;
/** How far a label can go to find room. */
const REACH = 250;
/** Times that every label may look for a better place. */
const PASSES = 4;

/**
 * Finds a place for the name of every star. Names never cover each other while
 * there is room left, and avoid the other stars, the tracks and the obstacles.
 *
 * Each star tries every place around it and takes the cheapest one, from top to
 * bottom. Then each one moves again if the others have left a better place. With
 * a dozen stars this is enough, and the same sky always gives the same labels.
 */
export function placeLabels(
  stars: Labelled[],
  tracks: Point[][],
  obstacles: Box[],
  frame: Box,
): Label[] {
  const dots = tracks.flatMap(sampleTrack);
  const placed = new Map<Labelled, Label>();

  /** Gives up as soon as the sum goes over the limit, so most places cost nothing. */
  const price = (star: Labelled, label: Label, limit: number): number => {
    const outside =
      Math.max(0, frame.x - label.x, frame.y - label.y) +
      Math.max(
        0,
        label.x + label.width - frame.x - frame.width,
        label.y + label.height - frame.y - frame.height,
      );
    let sum = outside > 0 ? 5000 + outside : 0;
    sum += Math.abs(centre(label) - star.y) * 0.5;
    if (label.side === 'left') sum += 6;
    if (sum >= limit) return sum;

    const end = anchor(label);
    for (const [other, box] of placed) {
      if (other === star) continue;
      if (overlaps(label, box)) sum += 1000;
      if (crosses(star, end, other, anchor(box))) sum += 60;
      if (strikes(star, end, box) || strikes(other, anchor(box), label)) sum += 60;
    }
    for (const box of obstacles) {
      if (overlaps(label, box)) sum += 60;
      if (strikes(star, end, box)) sum += 60;
    }
    for (const other of stars) {
      if (other === star) continue;
      if (covers(label, other, other.radius)) sum += 40;
      // A line that goes through another star seems to name that one.
      if (distance(other, star, end) < other.radius) sum += 40;
    }
    if (sum >= limit) return sum;
    for (const dot of dots) if (covers(label, dot, 0)) sum += 1.2;
    return sum;
  };

  const place = (star: Labelled) => {
    let best: Label | undefined;
    let lowest = Number.POSITIVE_INFINITY;
    for (const side of ['right', 'left'] as const) {
      const edge = side === 'right' ? star.x + star.radius + GAP : star.x - star.radius - GAP;
      // Names that share a corner line up on the same edge.
      const edges = new Set([edge]);
      for (const [other, label] of placed) {
        const shared = label.side === 'right' ? label.x : label.x + label.width;
        const away = side === 'right' ? shared - edge : edge - shared;
        if (other !== star && label.side === side && away > 0 && away < 90) edges.add(shared);
      }
      for (const at of edges) {
        const bonus = at === edge ? 0 : 8;
        const stride = star.height / 2;
        for (let step = 0; step * stride < REACH * 2; step++) {
          const shift = (step % 2 ? 1 : -1) * Math.ceil(step / 2) * stride;
          const label: Label = {
            x: side === 'right' ? at : at - star.width,
            y: star.y + shift - star.height / 2,
            width: star.width,
            height: star.height,
            side,
          };
          const cost = price(star, label, lowest + bonus) - bonus;
          if (cost < lowest) {
            lowest = cost;
            best = label;
          }
        }
      }
    }
    if (best) placed.set(star, best);
  };

  const order = [...stars].sort((a, b) => a.y - b.y || a.x - b.x);
  for (let pass = 0; pass <= PASSES; pass++) order.forEach(place);
  return stars.flatMap((star) => placed.get(star) ?? []);
}

/** Where the line between a star and its label ends. */
export const anchor = (label: Label): Point => ({
  x: label.side === 'right' ? label.x - 4 : label.x + label.width + 4,
  y: centre(label),
});

const centre = (box: Box) => box.y + box.height / 2;

export const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const covers = (box: Box, point: Point, margin: number) =>
  point.x > box.x - margin &&
  point.x < box.x + box.width + margin &&
  point.y > box.y - margin &&
  point.y < box.y + box.height + margin;

/** Whether segment ab crosses segment cd. */
function crosses(a: Point, b: Point, c: Point, d: Point) {
  const turn = (p: Point, q: Point, r: Point) =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

/** From a point to segment ab. */
function distance(point: Point, a: Point, b: Point) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(a.x + dx * t - point.x, a.y + dy * t - point.y);
}

/** Whether segment ab goes through a box, seen as its two diagonals. */
function strikes(a: Point, b: Point, box: Box) {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  return (
    crosses(a, b, box, { x: right, y: bottom }) ||
    crosses(a, b, { x: right, y: box.y }, { x: box.x, y: bottom })
  );
}

/** A dot every few pixels, whatever the length of the segments. */
function sampleTrack(track: Point[]): Point[] {
  return track.flatMap((to, i) => {
    const from = track[i - 1];
    if (!from) return [to];
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 6);
    return Array.from({ length: steps }, (_, step) => {
      const t = (step + 1) / steps;
      return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    });
  });
}

/** Height of the name of a planet, with the gap between them. */
const NAME = 23;

export interface Named extends Point {
  login: string;
  size: number;
  /** Room that the name needs. */
  width: number;
  /** Where the name is now, if it can be read. */
  side: Side | null;
}
export type Side = 'above' | 'below';
export const nameTop = ({ y, size }: { y: number; size: number }, side: Side) =>
  side === 'above' ? y - size - NAME : y + size + 4;

export interface Nameplate extends Box {
  side: Side;
}

/**
 * Where the names of the planets go: above, or below when something is in the way.
 * They stay inside `sky`, and never cover each other nor the `texts` of the page.
 * A name that can be read already chooses first and keeps its side, so that nothing
 * flickers when two planets cross.
 */
export function placeNames(planets: Named[], sky: Box, texts: Box[]): Map<string, Nameplate> {
  const taken = [...texts];
  const placed = new Map<string, Nameplate>();
  for (const { login, x, y, size, width, side } of planets.toSorted(
    (a, b) => Number(b.side !== null) - Number(a.side !== null),
  )) {
    // Off the screen, or under the timeline.
    if (x < sky.x || x > sky.x + sky.width || y < sky.y || y > sky.y + sky.height) continue;
    const left = Math.max(sky.x, Math.min(sky.x + sky.width - width, x - width / 2));
    const sides: Side[] = side === 'below' ? ['below', 'above'] : ['above', 'below'];
    for (const side of sides) {
      const top = nameTop({ y, size }, side);
      const plate = { x: left, y: top, width, height: NAME - 4, side };
      if (top < sky.y || top + plate.height > sky.y + sky.height) continue;
      if (taken.some((box) => touches(plate, box))) continue;
      taken.push(plate);
      placed.set(login, plate);
      break;
    }
  }
  return placed;
}

const touches = (a: Box, b: Box) =>
  a.x < b.x + b.width + 6 &&
  b.x < a.x + a.width + 6 &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;
