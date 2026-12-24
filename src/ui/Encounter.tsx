import type { ReactNode } from 'react';
import { formatMass, plural } from '../core/format.ts';
import type { StarState } from '../core/life.ts';
import { collisionResult, FINISH, IMPACT, type Outcome, touchOf } from '../core/studio.ts';

const beats: Record<Outcome, [string, string, string]> = {
  'Stellar merger': ['A bridge of plasma', 'The envelopes collide', 'A new star ignites'],
  'Core collapse': ['The cores draw together', 'Supernova', 'The core collapses'],
  Kilonova: ['Two neutron stars spiral in', 'Kilonova', 'Polar jets break through'],
  'Tidal disruption': [
    'The star stretches into a stream',
    'Tidal disruption',
    'Debris feeds the disc',
  ],
  'Black hole merger': ['The horizons draw together', 'Black hole merger', 'Ripples in spacetime'],
};

interface Props {
  pair: readonly [StarState, StarState];
  names: string[];
  time: number;
  paused: boolean;
  onSeek(time: number): void;
  onToggle(): void;
  onReset(): void;
}

/** During the collision the slider follows the encounter, leaving the two source histories alone. */
export function Encounter({ pair, names, time, paused, onSeek, onToggle, onReset }: Props) {
  const { end, name, body } = collisionResult(...pair);
  const [approach, impact, after] = beats[end];
  const final = time >= FINISH - 3;
  const stars = end === 'Stellar merger' || end === 'Core collapse';
  const phase =
    time < 3.5
      ? 'Decaying orbit'
      : stars && time > touchOf(end) + 0.4 && time < IMPACT
        ? 'One envelope, two cores'
        : time < IMPACT
          ? approach
          : time < IMPACT + 1.6
            ? impact
            : after;
  return (
    <section
      className="binary encounter"
      aria-label="Fictional collision"
      data-final={final || undefined}
    >
      <div className="encounter-title">
        <small>Fictional collision</small>
        <div>
          {names[0]} <span>×</span> {names[1]}
        </div>
      </div>
      <div className="encounter-outcome">
        <div role="status">
          <small>{final ? end : time < IMPACT ? 'Approach' : 'After contact'}</small>
          <h2>{final ? name : phase}</h2>
        </div>
        <p>
          <strong>{plural(body.commits, 'commit')}</strong>{' '}
          {final ? <> · {formatMass(body.mass)}</> : 'combined'}
        </p>
      </div>
      <FilmControls
        film="collision"
        time={time}
        end={FINISH}
        mark={IMPACT}
        paused={paused}
        moment={final ? name : phase}
        onSeek={onSeek}
        onToggle={onToggle}
        onReset={onReset}
      />
    </section>
  );
}

interface Controls {
  film: 'collision' | 'duel';
  time: number;
  end: number;
  /** A second to point out on the slider. */
  mark?: number;
  paused: boolean;
  /** What happens now, for those who cannot see it. */
  moment: string;
  children?: ReactNode;
  onSeek(time: number): void;
  onToggle(): void;
  onReset(): void;
}

/** The player under both films of a pair. */
export function FilmControls(props: Controls) {
  const { film, time, end, mark, paused, moment, children, onSeek, onToggle, onReset } = props;
  const action = `${time >= end ? 'Replay' : paused ? 'Play' : 'Pause'} ${film}`;
  return (
    <div className="encounter-controls">
      <button
        type="button"
        className="primary"
        aria-label={action}
        title={action}
        onClick={onToggle}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          {time >= end ? (
            <path
              d="M5 10a8 8 0 1 1 0 5M5 4v6h6"
              stroke="currentColor"
              strokeWidth="2.5"
              fill="none"
            />
          ) : (
            <path d={paused ? 'M6 3l15 9L6 21Z' : 'M5 4h5v16H5zm9 0h5v16h-5z'} />
          )}
        </svg>
      </button>
      <div className="encounter-track">
        {mark !== undefined && <i style={{ left: `${(100 * mark) / end}%` }} />}
        <input
          type="range"
          min="0"
          max={end}
          step="0.05"
          value={time}
          aria-label={film === 'duel' ? 'Duel timeline' : 'Collision timeline'}
          aria-valuetext={`${time.toFixed(1)} seconds · ${moment}`}
          onChange={(e) => onSeek(e.currentTarget.valueAsNumber)}
        />
      </div>
      <span>0:{String(Math.floor(time)).padStart(2, '0')}</span>
      {children}
      <button type="button" onClick={onReset}>
        Reset orbits
      </button>
    </div>
  );
}
