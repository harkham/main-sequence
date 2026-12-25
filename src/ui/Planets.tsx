import { plural } from '../core/format.ts';
import type { Life, StarState } from '../core/life.ts';
import { type PlanetKind, planetOf, planetSize } from '../core/planet.ts';
import { useStore } from './store.ts';

/** The ground of each family, then what stands out on it: a path, its colour, and its width if it is a line. */
const GROUNDS: Record<
  PlanetKind,
  { ground: number; marks: readonly (readonly [path: string, color: number, width?: number])[] }
> = {
  terra: {
    ground: 1,
    marks: [
      [
        'M-.2-.72C.3-.9.7-.5.55-.2S.1 0 .05-.25-.5-.5-.2-.72ZM.1.25C.45.1.7.35.5.6S0 .8-.05.6 0 .3.1.25Z',
        2,
      ],
      ['M-.3.95Q0 .8.3.95Z', 3],
    ],
  },
  ocean: {
    ground: 1,
    marks: [
      ['M-.6-.35Q.1-.65.75-.3M-.3.45Q.3.2.8.42', 3, 0.14],
      ['M.2-.05l.22.05-.05.16-.2-.04Z', 2],
    ],
  },
  gas: {
    ground: 2,
    marks: [
      ['M-.83-.45H.83M-.97.12H.97M-.75.6H.75', 0, 0.2],
      ['M-.97.12H.97', 1, 0.07],
    ],
  },
  'frozen-giant': { ground: 1, marks: [['M-.88-.3H.88M-.85.42H.85', 2, 0.16]] },
  lava: { ground: 1, marks: [['M-.4-.85L0-.3-.3.2.2.9M0-.3L.85-.45M-.3.2L.9.3', 2, 0.17]] },
  desert: {
    ground: 2,
    marks: [
      ['M-.9.1Q-.2-.25.3.05T.95.2L.8.55Q.2.3-.8.55Z', 1],
      ['M-.42-.9Q0-.66.42-.9Q0-1.08-.42-.9Z', 3],
    ],
  },
  ice: { ground: 1, marks: [['M-.6-.75Q.1-.1.35.9M.85-.45Q0 0-.8.5M.1-.95Q.5 0 .9.35', 3, 0.09]] },
  rock: {
    ground: 1,
    marks: [
      [
        'M.42-.3m-.24 0a.24.24 0 1 0 .48 0a.24.24 0 1 0-.48 0M.1.42m-.32 0a.32.32 0 1 0 .64 0a.32.32 0 1 0-.64 0M-.2-.45m-.14 0a.14.14 0 1 0 .28 0a.14.14 0 1 0-.28 0',
        0,
      ],
    ],
  },
  cloud: { ground: 1, marks: [['M-.75-.5Q.3-.4.72 0Q.3.4-.75.5', 2, 0.2]] },
  ember: { ground: 1, marks: [['M-.85-.42H.85M-.98.1H.98M-.8.55H.8', 3, 0.1]] },
};

/**
 * A planet with the colours and the proportions of its double in the scene. The star is
 * on the right of the page, but the light of a portrait comes from the left.
 */
export function PlanetIcon(props: {
  login: string;
  commits: number;
  most: number;
  portrait?: boolean;
}) {
  const { kind, colors, rings, roll } = planetOf(props.login);
  const { ground, marks } = GROUNDS[kind];
  const half = (front: boolean) => {
    if (!rings) return null;
    const across = (rings.inner + rings.outer) / 2;
    return (
      <path
        d={`M${-across} 0A${across} ${across * 0.3} 0 0 ${front ? 0 : 1} ${across} 0`}
        fill="none"
        stroke={rings.color}
        strokeWidth="0.2"
      />
    );
  };
  const leaning = `rotate(${((-roll * 180) / Math.PI).toFixed(0)})`;
  return (
    <svg
      viewBox="-1 -1 2 2"
      width={9 + 17 * planetSize(props.commits, props.most)}
      overflow="visible"
      aria-hidden="true"
    >
      <g transform={leaning}>
        {half(false)}
        <circle r="1" fill={colors[ground]} />
        {marks.map(([path, color, width]) => (
          <path
            key={path}
            d={path}
            fill={width ? 'none' : colors[color]}
            stroke={width ? colors[color] : undefined}
            strokeWidth={width}
            strokeLinejoin="round"
          />
        ))}
      </g>
      <path
        d="M0-1A1 1 0 0 0 0 1A1.9 1.9 0 0 1 0-1Z"
        transform={props.portrait ? 'scale(-1 1)' : undefined}
        fill="#02040a"
        fillOpacity=".62"
      />
      <g transform={leaning}>{half(true)}</g>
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
