import type { CSSProperties } from 'react';
import { dateOfWeek, formatMonth, plural } from '../core/format.ts';
import type { Life, StarState } from '../core/life.ts';
import { readings, stageName } from '../core/narrative.ts';
import { toCss } from '../core/physics.ts';
import { starlight } from '../core/spectrum.ts';
import { Spectrum } from './Spectrum.tsx';

/** What the panel of a repository says, at the pace of the film. */
export function Replay({ life, star }: { life: Life; star: StarState }) {
  // An event goes by in a blink. The last one stays until the next.
  const event = life.events.findLast((e) => e.at <= star.time && e.kind !== 'ignition');
  return (
    <div className="replay" style={{ '--starlight': toCss(starlight(star)) } as CSSProperties}>
      <p className="stage-name">
        <b>{stageName(life, star)}</b>
        <span>{event?.title}</span>
      </p>
      <dl className="readings">
        {readings(life, star).map(({ label, value, meaning }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
            <dd className="meaning">{meaning}</dd>
          </div>
        ))}
      </dl>
      <div
        className="band"
        aria-hidden="true"
        style={{ '--progress': star.time / life.duration } as CSSProperties}
      >
        <Spectrum life={life} />
        <div className="unseen" />
        <div className="playhead" />
      </div>
      <p className="pace">
        <span>{formatMonth(dateOfWeek(life.history.startWeek, star.week))}</span>
        <span>
          <b>{plural(star.phase === 'nebula' ? 0 : star.commits, 'commit')}</b>
        </span>
      </p>
    </div>
  );
}
