import { clamp, lerp, smoothstep } from '../core/physics.ts';
import { hash, random } from '../core/random.ts';

export interface Point {
  x: number;
  y: number;
}

export interface Beacon extends Point {
  tint: string;
  radius: number;
}

interface Particle extends Point {
  z: number;
  size: number;
  colour: number;
}

const start = 110;
const palette = ['#8bbfff', '#d2e7ff', '#fff1cb', '#c4afff', '#ffac90'];

// An off-axis perspective camera. Its optical centre moves across the frame
// while the sight line stays on the repository at the world origin.
export function camera(
  t: number,
  from: Point,
  to: Point,
  width: number,
  height: number,
  drift: number,
) {
  const turn = smoothstep(0, 0.41, t);
  const dock = smoothstep(0.55, 0.97, t);
  const arc = Math.sin(Math.PI * smoothstep(0, 1, t));
  const bank = arc * (0.32 + Math.sin(drift * 0.4) * 0.07);
  return {
    x: lerp(lerp(from.x, width / 2, turn), to.x, dock),
    y: lerp(lerp(from.y, height / 2, turn), to.y, dock),
    focal: Math.max(width * 0.69, height * 0.91) / (1 + arc * 0.38),
    distance: start * Math.exp(-4.05 * smoothstep(0.04, 0.98, t)),
    pan: arc * (0.12 + 0.05 * Math.sin(drift * 0.53)),
    tilt: arc * Math.sin(2 * Math.PI * t + drift * 0.31) * 0.09,
    cos: Math.cos(bank),
    sin: Math.sin(bank),
  };
}

type Camera = ReturnType<typeof camera>;

export function project(eye: Camera, point: Point & { z: number }, result: Point) {
  const distance = eye.distance - point.z;
  if (distance < 0.05) return 0;
  const scale = eye.focal / distance;
  const x = point.x - eye.pan * point.z;
  const y = point.y - eye.tilt * point.z;
  result.x = eye.x + (x * eye.cos - y * eye.sin) * scale;
  result.y = eye.y + (x * eye.sin + y * eye.cos) * scale;
  return scale;
}

/** Feathered gas knots, drawn once and placed at different depths along the route. */
function mist(next: () => number, colour: string) {
  const texture = document.createElement('canvas');
  texture.width = 256;
  texture.height = 256;
  const ctx = texture.getContext('2d');
  if (!ctx) return texture;
  const knot = (x: number, y: number, r: number, amount: number, depth: number) => {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, colour);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.globalAlpha = amount;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    if (depth > 0)
      for (let i = 0; i < 5; i++) {
        const angle = next() * Math.PI * 2;
        const d = next() * r * 0.63;
        knot(x + Math.cos(angle) * d, y + Math.sin(angle) * d, r * 0.44, amount * 0.79, depth - 1);
      }
  };
  knot(128, 128, 100, 0.32, 4);
  return texture;
}

function flare(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, tint: string) {
  const halo = ctx.createRadialGradient(x, y, 0, x, y, 18 * r);
  halo.addColorStop(0, '#fff');
  halo.addColorStop(0.035, '#ffffffee');
  halo.addColorStop(0.065, tint);
  halo.addColorStop(0.17, '#5da6ff58');
  halo.addColorStop(0.48, '#396fe01b');
  halo.addColorStop(1, 'transparent');
  ctx.fillStyle = halo;
  ctx.fillRect(x - r * 18, y - r * 18, r * 36, r * 36);
  ctx.save();
  ctx.translate(x, y);
  const ray = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  ray.addColorStop(0, '#fff');
  ray.addColorStop(0.18, tint);
  ray.addColorStop(1, 'transparent');
  ctx.scale(16 * r, 0.13 * r);
  ctx.fillStyle = ray;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

export function starField(canvas: HTMLCanvasElement, repo: string) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas unavailable');
  const next = random(hash(repo));
  // Gas has no sharp edges. Blend those large overlapping sprites at a
  // lower resolution, retaining the native pixel grid for the star trails.
  const fog = document.createElement('canvas');
  const haze = fog.getContext('2d', { alpha: false });
  if (!haze) throw new Error('Canvas unavailable');
  const gas = [mist(next, '#355dcd'), mist(next, '#7c3ca8'), mist(next, '#bb5a41')];
  // Logarithmic depth keeps the density steady across the change of scale.
  const particles: Particle[] = Array.from({ length: 4200 }, (_, i) => {
    const depth = 1.5 * Math.exp(next() * 4.25);
    const a = next() * Math.PI * 2;
    const radius = depth * (0.018 + Math.sqrt(next()) * 0.78);
    return {
      x: radius * Math.cos(a),
      y: radius * Math.sin(a),
      z: i % 6 ? depth : -depth,
      size: depth * (0.00032 + 0.0013 * next() ** 5),
      colour: Math.floor(next() * palette.length),
    };
  });
  const clouds = Array.from({ length: 48 }, (_, i) => {
    const z = 1.5 * Math.exp((i / 48) * 4.25);
    const a = i * 0.37 + (i % 2) * Math.PI;
    const radius = (0.24 + next() * 0.42) * z;
    return {
      x: Math.cos(a) * radius,
      y: Math.sin(a) * radius,
      z,
      size: z * (0.58 + next() * 0.43),
      texture: gas[i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0],
    };
  });
  const head = { x: 0, y: 0 },
    tail = { x: 0, y: 0 };
  let previousT: number | undefined;
  let previousTime = 0;
  let exposure = 0.012;
  return (t: number, seconds: number, from: Beacon, to: Point, neighbours: Beacon[]) => {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    const ratio = Math.min(1.5, window.devicePixelRatio, 1800 / Math.max(width, height));
    const w = Math.round(width * ratio),
      h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      fog.width = Math.max(1, Math.round(width / 3));
      fog.height = Math.max(1, Math.round(height / 3));
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const eye = camera(t, from, to, width, height, seconds);
    // Shorten the trails as the flight slows to wait for GitHub.
    const dt = seconds - previousTime;
    const coasting = previousT === t;
    exposure = lerp(exposure, coasting ? 0 : 0.012, 1 - Math.exp(-dt * 9));
    previousTime = seconds;
    previousT = t;
    const before = camera(Math.max(0, t - exposure), from, to, width, height, seconds);
    haze.setTransform(fog.width / width, 0, 0, fog.height / height, 0, 0);
    haze.globalCompositeOperation = 'source-over';
    haze.globalAlpha = 1;
    haze.fillStyle = '#01030b';
    haze.fillRect(0, 0, width, height);
    haze.globalCompositeOperation = 'lighter';
    for (const cloud of clouds) {
      const size = project(eye, cloud, head) * cloud.size;
      if (
        !cloud.texture ||
        !size ||
        head.x + size < 0 ||
        head.x - size > width ||
        head.y + size < 0 ||
        head.y - size > height
      )
        continue;
      haze.globalAlpha = 0.56 * (1 - smoothstep(eye.focal, eye.focal * 2, size));
      if (haze.globalAlpha > 0)
        haze.drawImage(cloud.texture, head.x - size, head.y - size, 2 * size, 2 * size);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(fog, 0, 0, width, height);
    ctx.globalCompositeOperation = 'lighter';
    for (const point of particles) {
      const size = project(eye, point, head) * point.size;
      if (!size || head.x < 0 || head.x > width || head.y < 0 || head.y > height) continue;
      const colour = palette[point.colour] ?? 'white';
      ctx.globalAlpha = clamp(size * 0.65, 0.025, 0.95);
      if (
        project(before, point, tail) &&
        Math.abs(head.x - tail.x) + Math.abs(head.y - tail.y) > 2
      ) {
        ctx.beginPath();
        ctx.moveTo(tail.x, tail.y);
        ctx.lineTo(head.x, head.y);
        ctx.lineWidth = clamp(size * 0.65, 0.55, 2.4);
        ctx.strokeStyle = colour;
        ctx.stroke();
      }
      ctx.fillStyle = colour;
      const d = clamp(size, 0.7, 3.8);
      ctx.fillRect(head.x - d / 2, head.y - d / 2, d, d);
    }
    // Back-project the other visible repositories into the outer disc.
    const focal = Math.max(width * 0.69, height * 0.91);
    for (const [i, star] of neighbours.entries()) {
      const z = 40 + (i % 5) * 7;
      const scale = project(
        eye,
        {
          x: ((star.x - from.x) * (start - z)) / focal,
          y: ((star.y - from.y) * (start - z)) / focal,
          z,
        },
        head,
      );
      if (!scale) continue;
      const magnification = (scale * (start - z)) / focal;
      ctx.globalAlpha = 0.78 * (1 - smoothstep(1.6, 4, magnification));
      if (ctx.globalAlpha > 0) flare(ctx, head.x, head.y, star.radius * magnification, star.tint);
    }
    ctx.globalAlpha = 1;
    const radius = Math.min(from.radius, 8) * (start / eye.distance) ** 0.45;
    flare(ctx, eye.x, eye.y, radius, from.tint);
  };
}
