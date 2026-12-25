import { clamp, lerp } from './physics.ts';
import { hash, random } from './random.ts';

export type PlanetKind =
  | 'terra'
  | 'ocean'
  | 'gas'
  | 'frozen-giant'
  | 'lava'
  | 'desert'
  | 'ice'
  | 'rock'
  | 'cloud'
  | 'ember';

type Palette = readonly [string, string, string, string];

interface Family {
  name: string;
  /** How often it comes up, beside the others. */
  weight: number;
  /** How often it has rings, from 0 to 1. */
  rings: number;
  /** From the darkest part of the ground to the lightest, then an accent. */
  palettes: readonly Palette[];
  /** Colour of the light in the air, or the index of one in the palette, and how thick it is. */
  air: readonly [string | 0 | 1 | 2 | 3, number];
}

/**
 * Any change to this table, to the order of its lines or to the draws below gives
 * another planet to people who already have one. A test holds them in place.
 */
const FAMILIES: Readonly<Record<PlanetKind, Family>> = {
  // Sea, shallows, plants, dry land.
  terra: {
    name: 'Living world',
    weight: 14,
    rings: 0.06,
    palettes: [
      ['#0b2f5e', '#2f9db5', '#3f7d3a', '#b59a62'],
      ['#12365a', '#3fb0a5', '#7d8b2e', '#c7a66b'],
      ['#1b2a55', '#4a90b8', '#7a3f86', '#c08aa8'],
      ['#0f3a46', '#45b8a0', '#a8482f', '#d9a36b'],
      ['#14304d', '#5ab0c9', '#1f6b5c', '#9aa37a'],
    ],
    air: ['#5c9dff', 1],
  },
  // Deep water, shallows, islands, foam.
  ocean: {
    name: 'Ocean world',
    weight: 14,
    rings: 0.08,
    palettes: [
      ['#04215a', '#1f8cc4', '#d8c08a', '#ffffff'],
      ['#033f4d', '#22b8aa', '#e2cf9a', '#f4fffb'],
      ['#0a1b56', '#3a66e0', '#9fb0c4', '#f2f5ff'],
      ['#2b1558', '#7a52d8', '#cdb3e8', '#fbf4ff'],
      ['#07402f', '#3cc084', '#e6d9a2', '#f7fff2'],
    ],
    air: ['#62b4ff', 1.15],
  },
  // Belts, mid-tones, zones, storm.
  gas: {
    name: 'Gas giant',
    weight: 18,
    rings: 0.55,
    palettes: [
      ['#7a4b2c', '#c08a58', '#ead9b8', '#c2492e'],
      ['#8d7a55', '#cdb582', '#f2e6c3', '#b98a4c'],
      ['#5b2f52', '#b06a86', '#f0cdbf', '#e8d27a'],
      ['#3c4f3e', '#8ba37a', '#e3e3bd', '#c96f3b'],
      ['#3b3f63', '#8c84ad', '#ddd2e2', '#e08a5a'],
      ['#6b2f1f', '#c4673a', '#f1c48f', '#fff0d0'],
    ],
    air: [2, 0.4],
  },
  // Depths, mid-tones, high haze, dark storm.
  'frozen-giant': {
    name: 'Ice giant',
    weight: 11,
    rings: 0.4,
    palettes: [
      ['#123a8a', '#2f6fd0', '#8fc1f2', '#0c2458'],
      ['#3c8f9f', '#7fd0d6', '#c9f1ee', '#2c6f86'],
      ['#3a3a9a', '#6d76d8', '#b9c2f5', '#23235f'],
      ['#0e6a6f', '#2fb3a4', '#a6ecd0', '#0a4450'],
    ],
    air: [2, 0.8],
  },
  // Cold crust, ash, lava, white heat.
  lava: {
    name: 'Lava world',
    weight: 10,
    rings: 0.05,
    palettes: [
      ['#151012', '#4a3532', '#ff5a14', '#ffd27a'],
      ['#101117', '#353a47', '#ff3a1a', '#ffb45a'],
      ['#17110b', '#54402c', '#ff8a1c', '#fff0a0'],
      ['#0e0e1a', '#352f50', '#ff2f5e', '#ffb0a0'],
    ],
    air: [2, 0.4],
  },
  // Dark plains, sand, light dunes, polar frost.
  desert: {
    name: 'Desert world',
    weight: 10,
    rings: 0.08,
    palettes: [
      ['#5a2c1a', '#a9552c', '#d99560', '#f3ece0'],
      ['#7a5a32', '#c9a05e', '#ecd7a0', '#ffffff'],
      ['#4a2a2a', '#8f4f46', '#cf9a86', '#efe6e0'],
      ['#4b4436', '#948468', '#cfc0a0', '#f4f1ea'],
    ],
    air: [2, 0.5],
  },
  // Old ice, ice, snow, the salt in the cracks.
  ice: {
    name: 'Ice world',
    weight: 9,
    rings: 0.1,
    palettes: [
      ['#7fa6c4', '#dcebf4', '#ffffff', '#8a4f3a'],
      ['#5f95cc', '#cbe4f8', '#ffffff', '#2463a8'],
      ['#8a9fc8', '#e3e0f2', '#ffffff', '#6a4a9a'],
      ['#73b1ad', '#d6f0e8', '#ffffff', '#217371'],
    ],
    air: ['#a8d2ff', 0.45],
  },
  // Lava plains, highlands, young craters, dust.
  rock: {
    name: 'Cratered world',
    weight: 7,
    rings: 0.1,
    palettes: [
      ['#3a3835', '#7b766f', '#d5d0c6', '#9a9184'],
      ['#3b2f28', '#7f6a58', '#d6c1a5', '#a07a55'],
      ['#2b2f38', '#5f6775', '#b6c0d0', '#6d7f9a'],
      ['#4a2f2a', '#8c6258', '#dbb1a1', '#a5604a'],
    ],
    air: [2, 0],
  },
  // Shaded clouds, mid-tones, lit clouds, high haze.
  cloud: {
    name: 'Cloud world',
    weight: 8,
    rings: 0.05,
    palettes: [
      ['#a06a24', '#dcb060', '#f9ebbb', '#fff3cf'],
      ['#626f22', '#b3bf52', '#eff3b8', '#f6ffce'],
      ['#7f3f20', '#cf8352', '#f6d4a9', '#ffdcb0'],
      ['#6c4c70', '#b591b2', '#efdde8', '#ffe9f8'],
    ],
    air: [3, 1],
  },
  // Soot, belts, zones, the heat below.
  ember: {
    name: 'Hot giant',
    weight: 7,
    rings: 0.15,
    palettes: [
      ['#0d0a12', '#2f1729', '#6a2838', '#ff4a1e'],
      ['#0a0d18', '#1a2850', '#365699', '#ff6a2a'],
      ['#100b08', '#3a1c10', '#7a3a1a', '#ff8a30'],
    ],
    air: [3, 0.3],
  },
};

export const KINDS = Object.keys(FAMILIES) as PlanetKind[];

export interface PlanetRings {
  /** Edges, in radii of the planet. */
  inner: number;
  outer: number;
  /** 0 to 1: how much of the light they stop. */
  density: number;
  color: string;
}

/** Outer edge of the widest rings, in radii of the planet. */
export const RINGS = 1.92;

export interface PlanetLook {
  kind: PlanetKind;
  /** What it is, in words. */
  name: string;
  colors: Palette;
  air: { color: string; depth: number };
  rings: PlanetRings | null;
  /** Four numbers from 0 to 1 that each family reads in its own way. */
  form: readonly [number, number, number, number];
  /** Where the ground is cut out of the noise. */
  seed: number;
  /** Radians: how its poles lean, towards the eye and to the side. */
  lean: number;
  roll: number;
  /** Turns for each unit of time. Some go backwards. */
  spin: number;
}

const memory = new Map<string, PlanetLook>();

/**
 * Everyone has one planet, and always the same. It comes from the login alone, so it
 * follows them from one repository to the next, on every device, and nothing has to be
 * stored. Only its size depends on the repository.
 */
export function planetOf(login: string): PlanetLook {
  // GitHub does not tell capitals apart.
  const key = login.toLowerCase();
  const known = memory.get(key);
  if (known) return known;
  // Each trait has a draw of its own: a new one would leave the others as they are.
  const draw = (trait: string) => random(hash(`${trait}/${key}`))();
  const pick = <T>(trait: string, from: readonly T[]) =>
    from[Math.min(from.length - 1, Math.floor(draw(trait) * from.length))] as T;

  const total = KINDS.reduce((sum, k) => sum + FAMILIES[k].weight, 0);
  let left = draw('kind') * total;
  const kind =
    KINDS.find((k) => {
      left -= FAMILIES[k].weight;
      return left < 0;
    }) ?? 'gas';
  const family = FAMILIES[kind];
  const colors = pick('palette', family.palettes);
  const [air, depth] = family.air;
  const giant = kind === 'gas' || kind === 'frozen-giant' || kind === 'ember';
  let rings: PlanetRings | null = null;
  if (draw('rings') < family.rings) {
    const inner = lerp(1.24, 1.42, draw('ring inside'));
    rings = {
      inner,
      outer: clamp(inner + lerp(giant ? 0.3 : 0.16, 0.62, draw('ring width')), 0, RINGS),
      density: kind === 'frozen-giant' ? 0.55 : lerp(0.6, 1, draw('ring density')),
      color: pick('ring colour', ['#e6cb98', '#cdb8a4', '#aebfd8', '#dd9f78', '#a9c0b4']),
    };
  }
  const look: PlanetLook = {
    kind,
    name: rings && kind === 'gas' ? 'Ringed giant' : family.name,
    colors,
    air: { color: typeof air === 'number' ? colors[air] : air, depth },
    rings,
    form: [draw('form 1'), draw('form 2'), draw('form 3'), draw('form 4')],
    seed: draw('seed') * 100,
    lean: lerp(0.12, 0.42, draw('lean')),
    // The rings of a planet that lies on its side would stand in front of its name.
    roll: lerp(-0.45, 0.45, draw('roll')),
    spin: lerp(0.7, giant ? 2 : 1.2, draw('spin')) * (draw('way') < 0.12 ? -1 : 1),
  };
  memory.set(key, look);
  return look;
}

/** 0 to 1: its size beside that of the busiest contributor. */
export const planetSize = (commits: number, most: number) => (commits / Math.max(1, most)) ** 0.4;
