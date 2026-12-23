import { formatCount } from '../core/format.ts';
import { stateAt } from '../core/life.ts';
import { sizeOf } from '../core/scale.ts';
import { useStore } from './store.ts';

/** Diameter of the drawing when the hole is as big as it gets, in pixels. */
const FULL = 92;

/** The event horizon to scale, now and on the day it formed. */
export function HoleSize() {
  const life = useStore((s) => s.life);
  const star = useStore((s) => s.star);
  if (!life || star?.remnant !== 'black-hole' || star.phase === 'supernova') return null;
  const { width, newborn, world } = sizeOf(star.radius);
  const pixels = FULL / sizeOf(stateAt(life, life.duration).radius).width;
  const times = width / newborn;
  const middle = FULL / 2 + 2;
  return (
    <aside className="hole-size" aria-label="Size of the black hole">
      <p>
        <strong>{formatCount(Math.round(width))} km across</strong>
        {times >= 1.1 && `${times.toFixed(times < 10 ? 1 : 0)} times wider than at its birth`}
        <br />
        Could swallow {world}
      </p>
      <svg width={FULL + 4} height={FULL + 4} aria-hidden="true">
        <circle className="now" cx={middle} cy={middle} r={(width * pixels) / 2} />
        <circle className="newborn" cx={middle} cy={middle} r={(newborn * pixels) / 2} />
      </svg>
    </aside>
  );
}
