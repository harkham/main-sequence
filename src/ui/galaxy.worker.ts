import { hash, random } from '../core/random.ts';
import { extent, spiral } from './skyMap.ts';

// Periodic value noise. Each GitHub account has its own cloud structure.
function clouds(next: () => number) {
  const field = Float32Array.from({ length: 256 * 256 }, () => next() - 0.5);
  const at = (x: number, y: number) => field[(x & 255) + ((y & 255) << 8)] ?? 0;
  return (x: number, y: number) => {
    const i = Math.floor(x),
      j = Math.floor(y);
    const u = x - i,
      v = y - j;
    const a = u * u * (3 - 2 * u),
      b = v * v * (3 - 2 * v);
    return (
      (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) +
      (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
    );
  };
}

self.onmessage = ({ data: owner }: MessageEvent<string>) => {
  const size = 1024;
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const next = random(hash(owner.toLowerCase()));
  const noise = clouds(next);

  const radius = size / (2 * extent);
  const pixels = ctx.createImageData(size, size);
  const data = pixels.data;
  for (let row = 0; row < size; row++) {
    const y = (row - size / 2) / radius;
    for (let col = 0; col < size; col++) {
      const x = (col - size / 2) / radius;
      const r = Math.sqrt(x * x + y * y);
      if (r >= extent) continue;
      const angle = Math.atan2(y, x) - spiral(r);
      // Sample along the winding arms so the gas stretches into filaments.
      const u = r * Math.cos(angle) * 9,
        v = r * Math.sin(angle) * 16;
      const turbulence = noise(u, v) + 0.56 * noise(3 * u, 3 * v) + 0.32 * noise(8 * u, 8 * v);
      const cloudsAtPoint =
        noise(x * 13, y * 13) +
        0.66 * noise(x * 32, y * 32) +
        0.5 * noise(x * 80, y * 80) +
        0.35 * noise(x * 193, y * 193);
      const phase = angle + 0.37 * turbulence + 0.2 * cloudsAtPoint;
      const arm = Math.cos(phase) ** 12 + 0.35 * Math.cos(phase + 1.25) ** 20;
      const dust = Math.cos(phase + 0.31) ** 28;
      const light =
        (1 - 0.8 * dust) *
        Math.max(0.06, 1 + turbulence * 1.2 + cloudsAtPoint * 1.1 + (next() - 0.5) * 0.78);
      const blue = (0.14 + 0.71 * arm) * light;
      const pink = Math.max(0, cloudsAtPoint - 0.12) * (0.25 + arm);
      const core =
        1.6 * Math.exp(-r * 7) * (1 + 0.32 * turbulence) * (1 - dust * Math.min(0.6, r * 3));
      const i = (row * size + col) * 4;
      data[i] = 320 * core + 70 * blue + 272 * pink;
      data[i + 1] = 205 * core + 117 * blue + 12 * pink;
      data[i + 2] = 122 * core + 217 * blue + 83 * pink;
      data[i + 3] = 255 * Math.min(1, (extent - r) * 2.1);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  ctx.translate(size / 2, size / 2);
  ctx.globalCompositeOperation = 'lighter';
  // A granular layer of young stars above the dust lanes.
  for (let i = 0; i < 32000; i++) {
    const r = next() * 1.23;
    const a = spiral(r) + Math.PI * (i % 2) + (next() + next() - 1) * 0.68;
    const x = radius * (Math.cos(a) * r + 0.08 * (next() - 0.5));
    const y = radius * (Math.sin(a) * r + 0.08 * (next() - 0.5));
    const s = 0.55 + 1.9 * next() ** 7;
    ctx.fillStyle = i % 4 ? '#bce2ff' : '#ffae87';
    ctx.globalAlpha = Math.min(0.45, r, 1.23 - r) * (0.35 + next());
    ctx.fillRect(x, y, s, s);
  }
  ctx.globalAlpha = 1;
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 0.34);
  glow.addColorStop(0, '#fffada');
  glow.addColorStop(0.24, '#ffb04e6b');
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(-radius, -radius, 2 * radius, 2 * radius);
  const bitmap = canvas.transferToImageBitmap();
  self.postMessage(bitmap, { transfer: [bitmap] });
};
