import { Data3DTexture, LinearFilter, RepeatWrapping, RGBAFormat } from 'three';
import { random } from '../core/random.ts';

/** Lattice cells along each side of the texture. Shaders use them as a unit. */
const CELLS = 8;
/** Texels in a cell. */
const DETAIL = 8;
const SIZE = CELLS * DETAIL;

/**
 * A tileable 3D texture that every shader samples instead of computing noise:
 * gradient noise in red, cellular noise in green, two octaves of gradient noise
 * in blue. One lookup costs far less than a dozen hashes, which is what makes
 * ray marching affordable.
 */
export function createNoiseTexture(): Data3DTexture {
  const texture = new Data3DTexture(noiseData(), SIZE, SIZE, SIZE);
  texture.format = RGBAFormat;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function noiseData(): Uint8Array<ArrayBuffer> {
  const next = random(1609);
  const lattice = CELLS ** 3;
  const gradients = new Float32Array(lattice * 3);
  const points = new Float32Array(lattice * 3);
  for (let i = 0; i < lattice; i++) {
    const z = next() * 2 - 1;
    const angle = next() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    gradients.set([r * Math.cos(angle), r * Math.sin(angle), z], i * 3);
    points.set([next(), next(), next()], i * 3);
  }
  // Texels fall on the same few positions in every cell.
  const position = Float32Array.from({ length: DETAIL }, (_, i) => i / DETAIL);
  const fade = position.map((t) => t * t * t * (t * (t * 6 - 15) + 10));
  const corner = (x: number, y: number, z: number) =>
    (((x + CELLS) % CELLS) + CELLS * (((y + CELLS) % CELLS) + CELLS * ((z + CELLS) % CELLS))) * 3;

  const data = new Uint8Array(SIZE ** 3 * 4).fill(255);
  for (let cz = 0; cz < CELLS; cz++) {
    for (let cy = 0; cy < CELLS; cy++) {
      for (let cx = 0; cx < CELLS; cx++) {
        const corners: number[] = [];
        for (let c = 0; c < 8; c++) {
          corners.push(corner(cx + (c & 1), cy + ((c >> 1) & 1), cz + (c >> 2)));
        }
        const neighbours: number[] = [];
        for (let n = 0; n < 27; n++) {
          const dx = (n % 3) - 1;
          const dy = (Math.floor(n / 3) % 3) - 1;
          const dz = Math.floor(n / 9) - 1;
          const p = corner(cx + dx, cy + dy, cz + dz);
          neighbours.push(
            dx + (points[p] as number),
            dy + (points[p + 1] as number),
            dz + (points[p + 2] as number),
          );
        }

        for (let k = 0; k < DETAIL; k++) {
          for (let j = 0; j < DETAIL; j++) {
            for (let i = 0; i < DETAIL; i++) {
              const x = position[i] as number;
              const y = position[j] as number;
              const z = position[k] as number;
              const u = fade[i] as number;
              const v = fade[j] as number;
              const w = fade[k] as number;

              let gradient = 0;
              for (let c = 0; c < 8; c++) {
                const dx = c & 1;
                const dy = (c >> 1) & 1;
                const dz = c >> 2;
                const g = corners[c] as number;
                gradient +=
                  (dx ? u : 1 - u) *
                  (dy ? v : 1 - v) *
                  (dz ? w : 1 - w) *
                  ((gradients[g] as number) * (x - dx) +
                    (gradients[g + 1] as number) * (y - dy) +
                    (gradients[g + 2] as number) * (z - dz));
              }

              let nearest = 9;
              for (let n = 0; n < 81; n += 3) {
                const ex = (neighbours[n] as number) - x;
                const ey = (neighbours[n + 1] as number) - y;
                const ez = (neighbours[n + 2] as number) - z;
                const distance = ex * ex + ey * ey + ez * ez;
                if (distance < nearest) nearest = distance;
              }

              const texel =
                (cx * DETAIL + i + SIZE * (cy * DETAIL + j + SIZE * (cz * DETAIL + k))) * 4;
              data[texel] = Math.max(0, Math.min(255, (gradient * 0.85 + 0.5) * 255));
              data[texel + 1] = Math.max(0, 1 - Math.sqrt(nearest)) * 255;
            }
          }
        }
      }
    }
  }

  // Twice the frequency still tiles. The offset keeps the two lattices apart.
  const twice = (n: number) => (n * 2 + 13) % SIZE;
  for (let z = 0, texel = 0; z < SIZE; z++) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++, texel += 4) {
        const octave = (twice(x) + SIZE * (twice(y) + SIZE * twice(z))) * 4;
        data[texel + 2] = 0.6625 * (data[texel] as number) + 0.3375 * (data[octave] as number);
      }
    }
  }
  return data;
}

/** Shared GLSL. Coordinates are in noise cells. */
export const NOISE_GLSL = /* glsl */ `
uniform highp sampler3D uNoise;
float gradientNoise(vec3 p) { return texture(uNoise, p / ${CELLS}.0).r; }
float cells(vec3 p) { return texture(uNoise, p / ${CELLS}.0).g; }
/** Four octaves in two lookups. */
float fbm(vec3 p) {
  return 0.8 * texture(uNoise, p / ${CELLS}.0).b
    + 0.2 * texture(uNoise, (p * 4.11 + 5.1) / ${CELLS}.0).b;
}
float ridge(float n) { return 1.0 - abs(2.0 * n - 1.0); }
/** Interleaved gradient noise: turns banding into invisible grain. */
float dither(vec2 pixel) {
  return fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
}
vec2 hitSphere(vec3 origin, vec3 direction, float radius) {
  float b = dot(origin, direction);
  float h = b * b - dot(origin, origin) + radius * radius;
  if (h < 0.0) return vec2(1e9, -1e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
`;
