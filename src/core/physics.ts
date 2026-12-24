import type { Remnant } from './types.ts';

/** Surface temperature of the Sun, in kelvin. */
export const SUN_TEMPERATURE = 5772;
/** Radius of the Sun, in kilometres. */
export const SUN_RADIUS_KM = 695_700;

/** Below 8 solar masses a star dies quietly; above, its core collapses. */
export const SUPERNOVA_MASS = 8;
/**
 * Above roughly 20 solar masses nothing stops the collapse. Such a star does not
 * wait for its fuel to run out: it explodes as soon as it is this heavy.
 */
export const BLACK_HOLE_MASS = 20;
/** Commits it takes to light a star. With fewer, the dust stays in suspension. */
export const FIRST_LIGHT = 5;

export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Interpolates orders of magnitude. Both ends must be positive. */
export const logLerp = (a: number, b: number, t: number) =>
  Math.exp(lerp(Math.log(a), Math.log(b), t));
export const smoothstep = (lo: number, hi: number, x: number) => {
  const t = clamp((x - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
};
/** Rises from a to b, and falls back from c to d. */
export const plateau = (a: number, b: number, c: number, d: number, x: number) =>
  smoothstep(a, b, x) * (1 - smoothstep(c, d, x));

/**
 * The one invented law of this universe: a hundred commits weigh one Sun.
 * The square root keeps a weekend project and Linux on the same chart.
 */
export const massFromCommits = (commits: number) => Math.max(0.1, 0.1 * Math.sqrt(commits));
export const commitsFromMass = (mass: number) => (mass / 0.1) ** 2;

export function fateOf(mass: number): Remnant {
  if (mass < SUPERNOVA_MASS) return 'white-dwarf';
  return mass < BLACK_HOLE_MASS ? 'neutron-star' : 'black-hole';
}

/** Main-sequence scaling relations: T ∝ M^0.5 and R ∝ M^0.8. */
export const mainSequenceTemperature = (mass: number) =>
  clamp(SUN_TEMPERATURE * Math.sqrt(mass), 2700, 40_000);
export const mainSequenceRadius = (mass: number) => mass ** 0.8;

/** Giants cool towards the Hayashi limit, near 3,500 K, whatever their mass. */
export const giantTemperature = (mass: number) => clamp(3700 - 12 * mass, 3300, 3700);
export const giantRadius = (mass: number) => Math.min(1500, 90 * mass ** 0.7);

/** Stefan-Boltzmann law, in solar units. */
export const luminosityOf = (radius: number, temperature: number) =>
  radius ** 2 * (temperature / SUN_TEMPERATURE) ** 4;

export function remnantBody(kind: Remnant, mass: number) {
  switch (kind) {
    case 'white-dwarf':
      return {
        mass: Math.min(1.35, 0.5 + 0.1 * mass),
        radius: 0.0126,
        temperature: 28_000,
      };
    case 'neutron-star':
      return {
        mass: 1.4 + 0.04 * (mass - 8),
        radius: 12 / SUN_RADIUS_KM,
        temperature: 600_000,
      };
    case 'black-hole': {
      // The outer layers are lost in the blast. All that comes later falls in.
      const core = 0.35 * BLACK_HOLE_MASS + Math.max(0, mass - BLACK_HOLE_MASS);
      // Schwarzschild radius: 2.95 km per solar mass.
      return {
        mass: core,
        radius: (2.95 * core) / SUN_RADIUS_KM,
        temperature: 0,
      };
    }
  }
}

/** What an astronomer would call a burning star, from its colour and its size. */
export function starName(temperature: number, radius: number, mass: number): string {
  const colour =
    temperature >= 10_000
      ? 'Blue'
      : temperature >= 7500
        ? 'White'
        : temperature >= 6000
          ? 'Pale yellow'
          : temperature >= 5200
            ? 'Yellow'
            : temperature >= 3900
              ? 'Orange'
              : 'Red';
  const swollen = radius / mainSequenceRadius(mass);
  if (swollen > 3) return `${colour} ${mass >= SUPERNOVA_MASS ? 'supergiant' : 'giant'}`;
  if (temperature >= 10_000) return mass >= SUPERNOVA_MASS ? 'Blue giant' : 'Blue star';
  if (temperature >= 6000) return `${colour} star`;
  return `${colour} dwarf`;
}

/**
 * Colour of a black body, in linear RGB with a peak of 1. Tanner Helland's fit
 * of the CIE data, with two liberties. Colours are more vivid: real stars are
 * paler than we like to imagine them. And white is hotter: 6,600 K on a screen,
 * but 9,600 K for astronomers, who took Vega as a reference. That is why they
 * call the Sun yellow.
 */
export function blackbody(temperature: number, saturation = 1.7): [number, number, number] {
  const seen = temperature * (1 - 0.16 * plateau(3500, 5500, 7500, 11_000, temperature));
  const t = clamp(seen, 1000, 40_000) / 100;
  const r = t <= 66 ? 1 : clamp(1.29294 * (t - 60) ** -0.1332);
  const g = t <= 66 ? clamp(0.39008 * Math.log(t) - 0.63184) : clamp(1.12989 * (t - 60) ** -0.0755);
  const b = t >= 66 ? 1 : t <= 19 ? 0 : clamp(0.54321 * Math.log(t - 10) - 1.19625);
  const linear = [r, g, b].map((c) => c ** (2.2 * saturation)) as [number, number, number];
  const peak = Math.max(...linear);
  return linear.map((c) => c / peak) as [number, number, number];
}

export function toCss([r, g, b]: readonly [number, number, number], gain = 1): string {
  const channel = (c: number) => Math.round(255 * clamp(c * gain) ** (1 / 2.2));
  return `rgb(${channel(r)} ${channel(g)} ${channel(b)})`;
}
