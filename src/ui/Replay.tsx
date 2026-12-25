import type { CSSProperties } from 'react';
import type { Life, StarState } from '../core/life.ts';
import { readings, replayCaption, stageName } from '../core/narrative.ts';
import { toCss } from '../core/physics.ts';
import { starlight } from '../core/spectrum.ts';
import { replayFeast, swallowedPlanets } from '../render/plunge.ts';
import { ProgressLine } from './CommitCount.tsx';
import { Spectrum } from './Spectrum.tsx';

/** What the panel of a repository says, at the pace of the film. */
export function Replay({
  life,
  star,
  stars,
  shown,
}: {
  life: Life;
  star: StarState;
  stars: number;
  shown: number;
}) {
  const lost = swallowedPlanets(life, star, replayFeast(life, star));
  // An event goes by in a blink. The last one stays until the next.
  const event = life.events.findLast((e) => e.at <= star.time && e.kind !== 'ignition');
  const why = replayCaption(life, star);
  return (
    <div className="replay" style={{ '--starlight': toCss(starlight(star)) } as CSSProperties}>
      <ProgressLine life={life} star={star} stars={stars} shown={shown} />
      <p className="stage-name">
        <b>{stageName(life, star)}</b>
        {/* The sentence below already says how it ends. */}
        <span>{event?.kind !== 'collapse' && event?.title}</span>
      </p>
      <p className="why" key={why}>
        {why}
      </p>
      <dl className="readings">
        {readings(life, star, lost).map(({ label, value, meaning }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
            {meaning && <dd className="meaning">{meaning}</dd>}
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
    </div>
  );
}
