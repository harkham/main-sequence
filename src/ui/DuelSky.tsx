import { useLayoutEffect, useRef } from 'react';
import type { DuelFrame } from '../core/duel.ts';
import { random } from '../core/random.ts';

/** Use the very same orbits and clock when the browser has no WebGL. */
function draw(ctx: CanvasRenderingContext2D, frame: DuelFrame) {
  const { width: w, height: h } = ctx.canvas;
  const rand = random(991);
  const zoom = Math.min(w / 2.97, h / 2.15) * frame.zoom;
  ctx.fillStyle = '#030614';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#d5e0ff';
  for (let i = 0; i < 1100; i++) {
    ctx.globalAlpha = rand() ** 2;
    ctx.fillRect(rand() * w, rand() * h, 1.3, 1.3);
  }
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-frame.roll);
  ctx.globalCompositeOperation = 'lighter';
  const colors = ['#48adff', '#ff862d'];
  for (const j of [0, 1] as const) {
    ctx.strokeStyle = colors[j] ?? 'white';
    for (let i = 0; i < 80; i++) {
      const drift = (rand() + rand() - 1) * 0.26;
      const twist = rand() * 2;
      ctx.lineWidth = i % 4 ? 1 : zoom * 0.06;
      ctx.globalAlpha = Math.max(0, 1 - frame.after) * (i % 4 ? 0.1 : 0.03);
      ctx.beginPath();
      for (let step = 0; step < 65; step++) {
        const age = step * 0.055,
          a = frame.phase + (1 - j) * Math.PI - age;
        const r =
          frame.orbit * (1 + frame.shift * (2 * j - 1)) * (1 + 0.065 * age + 0.055 * age * age) +
          drift +
          0.04 * Math.sin(5 * age + twist - frame.time);
        const k = (zoom * 4.8) / (4.8 - r * Math.sin(a) * Math.sqrt(1 - frame.tilt ** 2));
        ctx.lineTo(k * r * Math.cos(a), -k * r * Math.sin(a) * frame.tilt);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
  const [a, b] = frame.stars;
  for (const j of a[2] > b[2] ? ([1, 0] as const) : ([0, 1] as const)) {
    const [x, y, z, r] = frame.stars[j];
    if (!r) continue;
    const scale = (zoom * 4.8) / (4.8 - z);
    const cx = w / 2 + scale * x,
      cy = h / 2 - scale * y,
      R = scale * r;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 3 * R);
    const color = colors[j] ?? 'white';
    glow.addColorStop(0, 'white');
    glow.addColorStop(0.24, j ? '#ffe9a4' : '#c3eeff');
    glow.addColorStop(0.33, color);
    glow.addColorStop(0.34, `${color}99`);
    glow.addColorStop(1, `${color}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(cx - R * 3, cy - R * 3, R * 6, R * 6);
  }
  if (frame.after > 0 && frame.after < 1.6) {
    ctx.globalAlpha = 1 - frame.after / 1.6;
    ctx.strokeStyle = 'white';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, zoom * (0.25 + frame.after * 1.63), 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export function DuelSky({ frame }: { frame: DuelFrame }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(frame);
  useLayoutEffect(() => {
    latest.current = frame;
    const ctx = ref.current?.getContext('2d');
    if (ctx) draw(ctx, frame);
  }, [frame]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const resize = new ResizeObserver(() => {
      el.width = el.clientWidth;
      el.height = el.clientHeight;
      const ctx = el.getContext('2d');
      if (ctx) draw(ctx, latest.current);
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, []);
  return <canvas ref={ref} />;
}
