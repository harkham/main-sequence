import { BLACK_HOLE_MASS, remnantBody, SUN_RADIUS_KM } from './physics.ts';

/** Mean diameters in kilometres, from the smallest. */
const WORLDS = [
  [22, 'Phobos, a moon of Mars'],
  [167, 'Amalthea, a moon of Jupiter'],
  [270, 'Hyperion, a moon of Saturn'],
  [396, 'Mimas, a moon of Saturn'],
  [504, 'Enceladus, a moon of Saturn'],
  [940, 'the dwarf planet Ceres'],
  [1212, 'Charon, the moon of Pluto'],
  [2377, 'Pluto'],
  [3474, 'our Moon'],
] as const;

export interface HoleSize {
  /** Diameters of the event horizon, in kilometres. */
  width: number;
  newborn: number;
  /** The largest world it could swallow whole. */
  world: string;
}

/** `radius` is in solar radii, as everywhere in the simulation. */
export function sizeOf(radius: number): HoleSize {
  const width = 2 * radius * SUN_RADIUS_KM;
  return {
    width,
    newborn: 2 * remnantBody('black-hole', BLACK_HOLE_MASS).radius * SUN_RADIUS_KM,
    world: WORLDS.findLast(([diameter]) => diameter <= width)?.[1] ?? 'a small asteroid',
  };
}
