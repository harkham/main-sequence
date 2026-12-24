import { plural } from '../core/format.ts';
import type { Life, StarState } from '../core/life.ts';
import { planetOf, planetSize } from '../core/planet.ts';
import { useStore } from './store.ts';

const css = ([hue, saturation, lightness]: readonly [number, number, number]) =>
  `hsl(${(hue * 360).toFixed(0)} ${saturation * 100}% ${lightness * 100}%)`;

/** A planet with the colours and the proportions of its double in the scene. */
export function PlanetIcon(props: { login: string; commits: number; most: number }) {
  const { ground, clouds } = planetOf(props.login);
  return (
    <svg
      viewBox="-1 -1 2 2"
      width={9 + 17 * planetSize(props.commits, props.most)}
      aria-hidden="true"
    >
      <circle r="1" style={{ fill: css(ground) }} />
      {/* The side that faces the star, on the right of the page. */}
      <path d="M0-1A1 1 0 0 1 0 1A1.25 1.25 0 0 1 0-1Z" style={{ fill: css(clouds) }} />
    </svg>
  );
}

/**
 * The planets around the star at this moment, one for each main contributor. They
 * have the colours and the proportions of the scene, and point at their double there.
 * `lost` is how many the black hole has eaten: the first ones go first.
 */
export function Planets({
  life,
  star,
  lost,
  meaning,
}: {
  life: Life;
  star: StarState;
  lost: number;
  /** What the reading says about them, when none is pointed at. */
  meaning?: string;
}) {
  const pointed = useStore((s) => s.pointed);
  const { contributors } = life.history;
  if (!contributors.length) return null;
  const most = Math.max(...contributors.map((c) => c.commits));
  const present =
    star.phase === 'nebula' ? [] : contributors.filter((c) => c.firstWeek <= star.week).slice(lost);
  const person = present.find((c) => c.login === pointed);
  const point = (login: string | null) => useStore.setState({ pointed: login });

  return (
    <div className="planets">
      <ul aria-label="Planets">
        {present.map(({ login, commits }) => (
          <li key={login}>
            <button
              type="button"
              aria-label={`${login}, ${plural(commits, 'commit')}`}
              onPointerEnter={() => point(login)}
              onPointerLeave={() => point(null)}
              onFocus={() => point(login)}
              onBlur={() => point(null)}
              onClick={() => {
                point(null);
                useStore.getState().openStudio('Planets', login);
              }}
            >
              <PlanetIcon login={login} commits={commits} most={most} />
            </button>
          </li>
        ))}
      </ul>
      <p aria-hidden="true">
        {person ? (
          <>
            <strong>{person.login}</strong> {plural(person.commits, 'commit')}
          </>
        ) : (
          meaning
        )}
      </p>
    </div>
  );
}
