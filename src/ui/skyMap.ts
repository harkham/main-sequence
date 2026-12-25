import { hash, random } from '../core/random.ts';
import type { CodeItem, Project } from '../github/explore.ts';
import { type Label, type Labelled, placeLabels } from './labels.ts';

export type Body = CodeItem | Project;
const TAU = Math.PI * 2;

const colours: Record<string, string> = {
  JavaScript: '#ffe283',
  TypeScript: '#76bcff',
  Python: '#81dedb',
  Go: '#73eaff',
  Rust: '#ffc096',
  Ruby: '#ff7d89',
  Java: '#edaa6c',
  Swift: '#ff9067',
  CSS: '#cda3ff',
  HTML: '#ff9774',
  Vue: '#65edbb',
  Shell: '#aee787',
  C: '#c4cdeb',
  'C++': '#ff98be',
  'C#': '#a1da79',
};

export function languageTint(language: string | null) {
  if (!language) return '#d9daef';
  return colours[language] ?? `hsl(${hash(language) % 360} 80% 75%)`;
}
export function colourOf(item: Body): string {
  if (item.kind === 'repo') return languageTint(item.language);
  if (item.kind !== 'folder') return '#b9c9e6';
  return ['#7acaff', '#ffae78', '#92e8cb', '#cdabff', '#facd80'][hash(item.name) % 5] ?? '#fff';
}

/** Stars of a galaxy that always show their name. The others show it when pointed at. */
export const NAMED = 12;

interface BodyPosition extends Labelled {
  orbit: number;
}

export function mapLayout(items: Body[], width: number, height: number) {
  const narrow = width < 540;
  const rx = Math.max(1, width / 2 - (narrow ? 22 : 52));
  const ry = Math.max(1, Math.min(height / 2 - 30, rx * (narrow ? 0.88 : 0.69)));
  const scale = Math.min(1, rx / 300, ry / 180);
  const bodies: BodyPosition[] = [];
  const galaxy = items[0]?.kind === 'repo';
  const crowded = galaxy && items.length > NAMED;
  const main = galaxy ? items.slice(0, NAMED) : items;
  const next = random(hash(items[0]?.name ?? ''));
  // A crowd needs smaller stars, and a wider range to tell the large ones apart.
  const starRadius = (stars: number) =>
    crowded
      ? 3 + Math.min(12, Math.log10(stars + 1) * 3)
      : 5 + Math.min(10, Math.log10(stars + 1) * 2.6);
  for (const [i, item] of main.entries()) {
    const radius =
      item.kind === 'repo'
        ? starRadius(item.stars)
        : (item.kind === 'folder' ? 11 : 4) +
          Math.min(
            item.kind === 'folder' ? 14 : 8,
            Math.log10(1 + item.size) * (item.kind === 'folder' ? 2 : 1.15),
          );
    const orbit = 0.32 + 0.68 * ((i + 1) / (main.length + 1)) ** 0.83;
    // Keep each object on its own orbit or arm. Try nearby angles for a clear hit target.
    const arm = (i % 2) * Math.PI + spiral(orbit);
    const start = galaxy ? arm : 0.72 + i * 2.4;
    let best = -Infinity;
    const body = {
      x: 0,
      y: 0,
      radius: radius * (0.47 + 0.53 * scale),
      width:
        galaxy && narrow
          ? Math.min(108, item.name.length * 7 + 10)
          : Math.min(narrow ? 82 : 140, item.name.length * 9 + 12),
      height: 22,
      orbit,
    };
    for (let n = 0; n < 36; n++) {
      const angle = start + (next() - 0.5) * (galaxy && n < 24 ? 1.4 : TAU);
      const x = width / 2 + rx * orbit * Math.cos(angle);
      const y = height / 2 + ry * orbit * Math.sin(angle);
      let gap = Math.hypot(x - width / 2, y - height / 2) - 25 * scale;
      for (const other of bodies)
        gap = Math.min(gap, Math.hypot(x - other.x, y - other.y) - Math.max(15, other.radius));
      if (gap > best) {
        best = gap;
        body.x = x;
        body.y = y;
      }
      if (gap > body.radius + 44) break;
    }
    bodies.push(body);
  }
  // The rest of the account fills the arms, wherever there is room.
  for (const [i, item] of items.slice(main.length).entries()) {
    const radius = (item.kind === 'repo' ? starRadius(item.stars) : 3) * (0.47 + 0.53 * scale);
    const body = {
      x: 0,
      y: 0,
      radius,
      width: Math.min(narrow ? 108 : 180, item.name.length * (narrow ? 7 : 9) + 12),
      height: 22,
      orbit: 0,
    };
    let best = -Infinity;
    for (let n = 0; n < 16; n++) {
      const orbit = 0.2 + 0.8 * next() ** 0.7;
      const angle = (i % 2) * Math.PI + spiral(orbit) + (next() + next() - 1) * 0.8;
      const x = width / 2 + rx * orbit * Math.cos(angle);
      const y = height / 2 + ry * orbit * Math.sin(angle);
      let gap = Infinity;
      for (const [k, other] of bodies.entries())
        gap = Math.min(
          gap,
          Math.hypot(x - other.x, y - other.y) - Math.max(k < NAMED ? 18 : 6, other.radius),
        );
      if (gap > best) {
        best = gap;
        Object.assign(body, { x, y, orbit });
      }
      if (gap > radius + 12) break;
    }
    bodies.push(body);
  }
  return { rx, ry, bodies, scale };
}

export function mapLabels(
  bodies: BodyPosition[],
  active: number,
  width: number,
  height: number,
  galaxy = false,
) {
  if (!width || !height) return new Map<number, Label>();
  const count = galaxy ? NAMED : width < 450 ? 4 : width < 650 ? 7 : 12;
  const indices = bodies
    .map((_, i) => i)
    .filter((i) => i !== active)
    .slice(0, count - 1);
  indices.unshift(active);
  // On a phone, names that avoid every small star at all costs end up far from their own.
  const crowd = galaxy && width < 540 ? bodies.slice(NAMED).map((body) => [body]) : [];
  const obstacles = bodies
    .filter((_, i) => crowd.length === 0 && !indices.includes(i))
    .map(({ x, y, radius }) => ({
      x: x - radius,
      y: y - radius,
      width: radius * 2,
      height: radius * 2,
    }));
  const size = width < 450 ? 36 : 74;
  obstacles.push({ x: (width - size) / 2, y: (height - size) / 2, width: size, height: size });
  const labels = placeLabels(
    indices
      .flatMap((i) => bodies[i] ?? [])
      .map((body) => (galaxy ? { ...body, radius: Math.max(12, body.radius) } : body)),
    crowd,
    obstacles,
    { x: 4, y: 4, width: width - 8, height: height - 8 },
  );
  const placed = new Map<number, Label>();
  for (const [k, i] of indices.entries()) {
    const label = labels[k];
    if (label) placed.set(i, label);
  }
  return placed;
}

/** Names one more star, without moving the names that are already there. */
export function nameBeside(
  labels: Map<number, Label>,
  bodies: BodyPosition[],
  active: number,
  width: number,
  height: number,
) {
  const body = bodies[active];
  if (!body || labels.has(active) || !width || !height) return labels;
  const [label] = placeLabels(
    [{ ...body, radius: Math.max(12, body.radius) }],
    [],
    [...labels.values()],
    {
      x: 4,
      y: 4,
      width: width - 8,
      height: height - 8,
    },
  );
  return label ? new Map(labels).set(active, label) : labels;
}

export const extent = 1.36;
export const spiral = (distance: number) => 4.8 * Math.log(distance + 0.16) - 0.94;

/** Draw the dust only once per layout. Selection and labels stay in the DOM. */
export function drawMap(
  canvas: HTMLCanvasElement,
  layout: ReturnType<typeof mapLayout>,
  galaxy: boolean,
  width: number,
  height: number,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const ratio = Math.min(2, window.devicePixelRatio);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.scale(ratio, ratio);
  ctx.translate(width / 2, height / 2);
  const { rx, ry, bodies, scale } = layout;
  const next = random(300);
  const glow = (x: number, y: number, r: number, colour: string) => {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, colour);
    gradient.addColorStop(1, 'transparent');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  };
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < (width * height) / 390; i++) {
    const r = 0.25 + next() ** 5 * 1.35;
    ctx.fillStyle = `rgba(182,207,255,${0.12 + next() ** 4 * 0.68})`;
    ctx.fillRect((next() - 0.5) * width, (next() - 0.5) * height, r, r);
  }
  if (galaxy) return;
  for (const { orbit } of bodies) {
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * orbit, ry * orbit, 0, 0, TAU);
    ctx.strokeStyle = 'rgba(151,187,245,0.22)';
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }
  const sun = Math.max(9, 24 * scale);
  glow(0, 0, 7 * sun, '#fe82423d');
  glow(0, 0, 3 * sun, '#ffae5399');
  glow(0, 0, 1.55 * sun, '#ffd56c');
  ctx.beginPath();
  ctx.arc(0, 0, sun, 0, TAU);
  ctx.fillStyle = '#ffe2ab';
  ctx.fill();
}
