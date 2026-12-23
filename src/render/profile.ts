import { lerp, smoothstep } from '../core/physics.ts';
import { momentAt, type ProfileStory } from '../core/profile.ts';
import { hash, random } from '../core/random.ts';
import { colourOf, extent, spiral } from '../ui/skyMap.ts';

const tau = Math.PI * 2;
type Position = { x: number; y: number; z: number };
const polar = (r: number, a: number, z: number) => ({ x: r * Math.cos(a), y: r * Math.sin(a), z });
const centre = { x: 0, y: 0, z: 0 };

export function constellation(story: ProfileStory, owner: string) {
  const seed = hash(owner.toLowerCase());
  const stars = story.births.map((birth, i) => {
    const randomise = random(hash(birth.project.repo));
    const r = 0.29 + 0.71 * ((i + 0.6) / story.births.length) ** 0.77;
    const angle = spiral(r) + Math.PI * ((i + seed) % 2) + (randomise() - 0.5) * 0.49;
    return {
      ...polar(r, angle, (randomise() - 0.46) * 0.21),
      birth,
      tint: colourOf(birth.project),
      size: 4.7 + Math.min(5, Math.log10(1 + birth.project.stars) * 1.6),
    };
  });
  const lookup = new Map(stars.map((star) => [star.birth.project.repo, star]));
  const events = story.highlights.flatMap((event) => {
    const star = lookup.get(event.project.repo);
    return star ? [{ ...event, star }] : [];
  });
  return { stars, lookup, events, angle: ((seed % 360) * Math.PI) / 180 };
}

type Galaxy = ReturnType<typeof constellation>;

function lens(scene: Galaxy, story: ProfileStory, time: number, width: number, height: number) {
  const narrow = width < 760;
  const opening = smoothstep(0, 4.2, time);
  const end = smoothstep(story.finale - 0.35, story.duration, time);
  const spin = scene.angle + time * 0.087 + 1.06 * opening + 0.58 * end;
  const tilt = lerp(1.34, 0.83, opening) + 0.21 * Math.sin(time * 0.4) * (1 - end) - 0.21 * end;
  const c = Math.cos(spin),
    s = Math.sin(spin),
    a = Math.cos(tilt),
    b = Math.sin(tilt);
  const focal = Math.max(width, height) * 1.07;
  const radius = narrow
    ? Math.min(width * 0.51, height * 0.31, Math.max(120, (height - 360) * 0.62))
    : Math.min(width * 0.38, height * 0.59);
  const zoom = lerp(1.66, 1.14, opening) + 0.1 * Math.sin(time * 0.7) * (1 - end) - 0.31 * end;
  const scale = radius * zoom;
  const offset = (point: Position) => {
    const y = point.x * s + point.y * c;
    const depth = scale * (y * b + point.z * a);
    const k = (scale * focal) / (focal - depth);
    return { x: (point.x * c - point.y * s) * k, y: (y * a - point.z * b) * k, k: k / scale };
  };
  // Follow each ignition, even on a narrow phone. Blend movements across
  // nearby events so a burst of many projects never shakes the camera.
  let tx = 0,
    ty = 0;
  let weight = 0;
  for (const event of scene.events) {
    const age = time - event.time;
    if (age < -0.68) break;
    if (age > 2.65) continue;
    const w = smoothstep(-0.68, 0.22, age) * (1 - smoothstep(0.35, 2.65, age));
    const point = offset(event.star);
    tx += point.x * w;
    ty += point.y * w;
    weight += w;
  }
  const track = ((1 - end) * (narrow ? 0.84 : 0.68)) / Math.max(weight, 1);
  const x = width * (narrow ? 0.5 : 0.625) - tx * track;
  const y = height * (narrow ? 0.51 : 0.445) - ty * track;
  const project = (point: Position) => {
    const p = offset(point);
    return { x: p.x + x, y: p.y + y, k: p.k };
  };
  const transform = `translate3d(${x}px,${y}px,0) perspective(${focal}px) rotateX(${tilt}rad) rotateZ(${spin}rad) scale(${(2 * extent * scale) / 1024}) translate(-50%,-50%)`;
  return { project, transform, end, opening };
}

function sun(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  tint: string,
  energy: number,
) {
  ctx.save();
  ctx.translate(x, y);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 11);
  glow.addColorStop(0, 'white');
  glow.addColorStop(0.055, 'white');
  glow.addColorStop(0.098, tint);
  glow.addColorStop(0.32, '#668fff3d');
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(-r * 11, -r * 11, r * 22, r * 22);
  const ray = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  ray.addColorStop(0, 'white');
  ray.addColorStop(0.2, tint);
  ray.addColorStop(1, 'transparent');
  ctx.fillStyle = ray;
  ctx.scale((8 + energy * 14) * r, 0.23 * r);
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

export function createShow(
  canvas: HTMLCanvasElement,
  disc: HTMLCanvasElement,
  owner: string,
  story: ProfileStory,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const scene = constellation(story, owner);
  const next = random(hash(owner));
  const dust = Array.from({ length: 3400 }, (_, i) => {
    const r = 0.04 + next() * 1.34;
    return {
      ...polar(
        r,
        spiral(r) + Math.PI * (i % 2) + (next() - 0.5) * 1.3,
        (next() + next() - 1) * 0.52,
      ),
      light: next() ** 4,
    };
  });
  const field = Array.from({ length: 1050 }, () => ({ x: next(), y: next(), size: next() ** 5 }));
  const sparks = Array.from({ length: 95 }, () =>
    polar(0.04 + next() * 0.22, next() * tau, (next() - 0.5) * 0.32),
  );
  const sprites = new Map<string, HTMLCanvasElement>();
  function sprite(tint: string) {
    let texture = sprites.get(tint);
    if (texture) return texture;
    texture = document.createElement('canvas');
    texture.width = 160;
    texture.height = 160;
    const paint = texture.getContext('2d');
    if (paint) sun(paint, 80, 80, 7, tint, 0);
    sprites.set(tint, texture);
    return texture;
  }
  return (time: number, labels: Map<string, HTMLButtonElement>) => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio, 1.6, 2100 / Math.max(w, h));
    const width = Math.round(w * dpr),
      height = Math.round(h * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const { project, transform, end, opening } = lens(scene, story, time, w, h);
    disc.style.transform = transform;
    disc.style.opacity = String(0.48 + 0.25 * opening + 0.18 * end);
    ctx.fillStyle = '#bad6ff';
    for (const point of field) {
      const size = 0.6 + 1.5 * point.size;
      ctx.globalAlpha = 0.22 + 0.58 * point.size;
      ctx.fillRect((point.x * w + time * (0.8 + point.size)) % w, point.y * h, size, size);
    }
    for (const particle of dust) {
      const { x, y, k } = project(particle);
      if (x < 0 || x > w || y < 0 || y > h) continue;
      ctx.globalAlpha = Math.min(0.92, (0.09 + 0.59 * particle.light) * k);
      const size = Math.min(4, k * (0.5 + particle.light * 1.1));
      ctx.fillRect(x, y, size, size);
    }
    const hub = project(centre);
    ctx.globalAlpha = 0.6;
    sun(ctx, hub.x, hub.y, 9 + 8 * (1 - opening), '#ffd1a0', 1);
    ctx.globalAlpha = 1;
    const active = momentAt(story, time);
    const compact = w < 760;
    const scale = compact ? 0.85 : 1;
    const positions = new Map<number, ReturnType<typeof project>>();
    for (const star of scene.stars) {
      const age = time - star.birth.time;
      if (age < 0) break;
      const p = project(star);
      positions.set(star.birth.count, p);
      if (p.x < -160 || p.x > w + 160 || p.y < -160 || p.y > h + 160) continue;
      const size =
        star.size * scale * Math.min(1.6, p.k) * (1 + 0.09 * Math.sin(time * 2 + star.x * 37));
      const r = size * Math.min(1, Math.sqrt(55 / story.births.length)) * 11;
      ctx.drawImage(sprite(star.tint), p.x - r, p.y - r, 2 * r, 2 * r);
    }

    // Connect stars in the same language as the camera pulls back.
    // Large accounts keep a legible sample of links over the full star field.
    if (end > 0) {
      const previous = new Map<string, ReturnType<typeof project>>();
      const stride = Math.ceil(scene.stars.length / 48);
      for (let i = 0; i < scene.stars.length; i += stride) {
        const star = scene.stars[i];
        const language = star?.birth.project.language;
        const dest = positions.get(i + 1);
        if (!dest || !language || !star) continue;
        const source = previous.get(language);
        previous.set(language, dest);
        if (!source) continue;
        const along = smoothstep(0.04, 0.82, end);
        const x = lerp(source.x, dest.x, along),
          y = lerp(source.y, dest.y, along);
        ctx.strokeStyle = star.tint;
        ctx.globalAlpha = along * (0.76 - 0.33 * end);
        ctx.lineWidth = 1.35;
        ctx.beginPath();
        ctx.moveTo(source.x, source.y);
        ctx.lineTo(x, y);
        ctx.stroke();
        if (along < 1) sun(ctx, x, y, 3.8, star.tint, 0.25);
      }
      ctx.globalAlpha = 1;
    }

    // One comet travels from the previous event to the next. Its tail is
    // sampled in world space, including the arch above the galactic plane.
    const arrival = scene.events.findIndex((event) => event.time >= time);
    const nextEvent = scene.events[arrival];
    if (nextEvent && nextEvent.time - time < 0.88) {
      const source = scene.events[arrival - 1]?.star ?? centre;
      const dest = nextEvent.star;
      const progress = smoothstep(-0.88, 0, time - nextEvent.time);
      ctx.strokeStyle = dest.tint;
      let last: ReturnType<typeof project> | undefined;
      for (let j = 0; j <= 32; j++) {
        const t = Math.max(0, progress - (32 - j) * 0.013);
        const point = project({
          x: lerp(source.x, dest.x, t),
          y: lerp(source.y, dest.y, t),
          z: lerp(source.z, dest.z, t) + 0.27 * Math.sin(t * Math.PI),
        });
        if (last) {
          ctx.globalAlpha = j / 34;
          ctx.lineWidth = 0.4 + 2 * (j / 32) ** 2;
          ctx.beginPath();
          ctx.moveTo(last.x, last.y);
          ctx.lineTo(point.x, point.y);
          ctx.stroke();
        }
        last = point;
      }
      if (last) sun(ctx, last.x, last.y, 3.8, dest.tint, 0.4);
    }

    for (const event of scene.events) {
      const age = time - event.time;
      if (age < 0) break;
      if (age > 1.8) continue;
      const star = event.star;
      const p = project(star);
      const burst = Math.exp(-age * 2.9) * (event.kind === 'birth' ? 1 : 0.58);
      ctx.globalAlpha = 1 - smoothstep(0.48, 1.8, age);
      sun(ctx, p.x, p.y, (star.size + burst * 17) * scale, star.tint, burst);
      ctx.strokeStyle = star.tint;
      ctx.globalAlpha = 0.66 * (1 - smoothstep(0.03, 1.25, age));
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      const shock = scale * (12 + 110 * (1 - Math.exp(-age * 2.1)));
      ctx.ellipse(p.x, p.y, shock, shock * 0.52, -0.31, 0, tau);
      ctx.stroke();
      ctx.fillStyle = star.tint;
      const travel = 1 - Math.exp(-age * 2);
      for (const spark of sparks) {
        const q = project({
          x: star.x + spark.x * travel,
          y: star.y + spark.y * travel,
          z: star.z + spark.z * travel,
        });
        const size = 1.5 + burst * 3;
        ctx.fillRect(q.x, q.y, size, size);
      }
    }
    ctx.globalAlpha = 1;
    const taken: { x: number; y: number }[] = [];
    for (const [repo, button] of labels) {
      const project = scene.lookup.get(repo);
      const p = project && positions.get(project.birth.count);
      const focus = repo === active?.project.repo && end < 0.45;
      button.hidden = !p || (!focus && end < 0.45);
      if (!p || button.hidden) continue;
      button.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,-50%)`;
      const show =
        p.y > 45 &&
        p.y < h - 125 &&
        p.x > (compact ? 10 : w * 0.28) &&
        p.x < w - 10 &&
        !taken.some((q) => Math.abs(p.x - q.x) < 135 && Math.abs(p.y - q.y) < 40);
      button.dataset.label = String(focus || show);
      if (show) taken.push(p);
      button.dataset.focus = String(focus);
    }
  };
}
