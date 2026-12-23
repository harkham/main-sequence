import { useEffect, useMemo, useRef, useState } from 'react';
import { blackbody, toCss } from '../core/physics.ts';
import { type AtlasEntry, atlasEntry } from '../github/atlas.ts';
import { anchor, placeLabels } from './labels.ts';
import { useStore } from './store.ts';

const HOT = 48_000;
const COLD = 2500;
const BRIGHT = 3e7;
const FAINT = 1e-3;
const MARGIN = { top: 34, right: 170, bottom: 66, left: 76 };
/** The padding of the page. The same number is in style.css. */
const BLEED = 16;

/**
 * The chart astronomers use to compare stars, first drawn around 1910 by
 * Hertzsprung and Russell. Hot stars go to the left, bright ones to the top.
 */
export function Atlas() {
  const open = useStore((s) => s.atlasOpen);
  const setOpen = useStore((s) => s.setAtlasOpen);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open && dialog.current?.open) dialog.current.close();
  }, [open]);

  return (
    <dialog className="atlas" ref={dialog} onClose={() => setOpen(false)} aria-labelledby="atlas">
      <header>
        <div>
          <h2 id="atlas">Atlas</h2>
          <p>
            Each line follows a repository from its first commit to today. Growing projects climb to
            the hot, bright side. When commits slow down, they drift to the red giants. Black holes
            stay where they exploded.
          </p>
        </div>
        <button type="button" className="quiet" onClick={() => setOpen(false)}>
          Close
        </button>
      </header>
      {open && <Diagram />}
    </dialog>
  );
}

function Diagram() {
  const atlas = useStore((s) => s.atlas);
  const life = useStore((s) => s.life);
  const observe = useStore((s) => s.observe);
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [active, setActive] = useState<string | null>(life?.history.repo ?? null);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { width, height } = size;
  const narrow = width < 640;
  const left = narrow ? 30 : MARGIN.left;
  const right = narrow ? 92 : MARGIN.right;
  const x = (t: number) =>
    left + ((Math.log(HOT) - Math.log(t)) / Math.log(HOT / COLD)) * (width - left - right);
  const y = (l: number) =>
    MARGIN.top +
    ((Math.log(BRIGHT) - Math.log(Math.max(l, FAINT))) / Math.log(BRIGHT / FAINT)) *
      (height - MARGIN.top - MARGIN.bottom);

  const entries = useMemo(() => {
    const current = life && !atlas.some((e) => e.repo === life.history.repo) && atlasEntry(life);
    return current ? [...atlas, current] : atlas;
  }, [atlas, life]);

  const stars = entries.map((entry) => {
    const [temperature, luminosity] = entry.track.at(-1) ?? [5772, 1];
    return {
      entry,
      temperature,
      x: x(temperature),
      y: y(luminosity),
      radius: 4 + 2.2 * Math.log10(1 + entry.mass * 4),
      // A small screen only has room for the names.
      width: Math.max(nameOf(entry).length * 8.8, narrow ? 0 : stageOf(entry).length * 7.3),
      height: narrow ? 21 : 38,
    };
  });
  const tracks = entries.map(({ track }) => track.map(([t, l]) => ({ x: x(t), y: y(l) })));
  const regions = [
    { name: 'Main sequence', x: x(9500) - 108, y: y(3) - 16, width: 108, height: 22 },
    { name: 'Red giants', x: x(3200), y: y(3e6) - 16, width: 80, height: 22 },
  ];
  const title = { x: 0, y: 0, width: narrow ? 240 : 0, height: MARGIN.top - 8 };
  // Names can use the padding of the page, on both sides.
  const page = { x: -BLEED, y: 0, width: width + 2 * BLEED, height: height - MARGIN.bottom };
  // Moving the pointer changes the active star, not the layout.
  // biome-ignore lint/correctness/useExhaustiveDependencies: all derived from these three
  const labels = useMemo(
    () => (width > 0 ? placeLabels(stars, tracks, [...regions, title], page) : []),
    [entries, width, height],
  );

  return (
    <div className="diagram" ref={frame}>
      {width > 0 && (
        <svg width={width} height={height}>
          <title>Hertzsprung-Russell diagram</title>
          <defs>
            <linearGradient
              id="temperature"
              gradientUnits="userSpaceOnUse"
              x1={left}
              x2={width - right}
              y1={0}
              y2={0}
            >
              {[40_000, 20_000, 10_000, 7000, 5500, 4000, 3000].map((t) => (
                <stop
                  key={t}
                  offset={(x(t) - left) / (width - left - right)}
                  stopColor={toCss(blackbody(t))}
                />
              ))}
            </linearGradient>
          </defs>
          <g className="axis">
            <rect
              x={left}
              y={height - MARGIN.bottom + 10}
              width={width - left - right}
              height={4}
              fill="url(#temperature)"
            />
            {(narrow ? [40_000, 10_000, 3000] : [40_000, 20_000, 10_000, 5000, 3000]).map((t) => (
              <text key={t} x={x(t)} y={height - MARGIN.bottom + 34} textAnchor="middle">
                {t.toLocaleString('en-US')} K
              </text>
            ))}
            <text x={narrow ? 0 : left} y={MARGIN.top - 14}>
              Brightness, compared with the Sun
            </text>
            <text x={narrow ? 0 : left} y={height - 4}>
              Surface temperature
            </text>
            {!narrow &&
              (
                [
                  [1e6, '1,000,000'],
                  [1e4, '10,000'],
                  [100, '100'],
                  [1, 'Our Sun'],
                  [0.01, '1/100'],
                ] as const
              ).map(([l, text]) => (
                <g key={l}>
                  <line x1={left} x2={width - right} y1={y(l)} y2={y(l)} />
                  <text x={left - 10} y={y(l) + 4} textAnchor="end">
                    {text}
                  </text>
                </g>
              ))}
            {regions.map((region) => (
              <text key={region.name} x={region.x} y={region.y + 16} className="region">
                {region.name}
              </text>
            ))}
          </g>
          {/* All the lines first, so that none of them crosses out a name. */}
          <g className="tracks">
            {tracks.map((track, i) => (
              <polyline
                key={entries[i]?.repo}
                points={track.map((point) => `${point.x},${point.y}`).join(' ')}
                stroke="url(#temperature)"
                data-active={active === entries[i]?.repo}
              />
            ))}
            {stars.map((star, i) => {
              const label = labels[i];
              if (!label) return null;
              const end = anchor(label);
              const length = Math.hypot(end.x - star.x, end.y - star.y);
              if (length < star.radius + 14) return null;
              const start = star.radius / length;
              return (
                <line
                  key={star.entry.repo}
                  x1={star.x + (end.x - star.x) * start}
                  y1={star.y + (end.y - star.y) * start}
                  x2={end.x}
                  y2={end.y}
                />
              );
            })}
          </g>
          {stars.map(({ entry, temperature, x: cx, y: cy, radius }, i) => {
            const label = labels[i];
            const color = toCss(blackbody(temperature));
            const go = () => void observe(entry.repo);
            return (
              // biome-ignore lint/a11y/useSemanticElements: SVG has no button element
              <g
                key={entry.repo}
                className="star"
                role="button"
                aria-label={`${nameOf(entry)} ${stageOf(entry)}`}
                tabIndex={0}
                onPointerEnter={() => setActive(entry.repo)}
                onFocus={() => setActive(entry.repo)}
                onClick={go}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  go();
                }}
              >
                <circle className="reach" cx={cx} cy={cy} r={22} />
                {entry.dead || isHole(entry) ? (
                  <circle cx={cx} cy={cy} r={radius} fill="#000" stroke={color} strokeWidth={2} />
                ) : (
                  <circle cx={cx} cy={cy} r={radius} fill={color} />
                )}
                {label && (
                  <text
                    x={label.side === 'right' ? label.x : label.x + label.width}
                    y={label.y + 16}
                    textAnchor={label.side === 'right' ? 'start' : 'end'}
                  >
                    <tspan className="repo">{nameOf(entry)}</tspan>{' '}
                    {!narrow && (
                      <tspan
                        className="stage"
                        x={label.side === 'right' ? label.x : label.x + label.width}
                        dy={17}
                      >
                        {stageOf(entry)}
                      </tspan>
                    )}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

const nameOf = ({ repo }: AtlasEntry) => repo.split('/')[1] ?? repo;
const isHole = ({ stage }: AtlasEntry) => /black hole/i.test(stage);
const stageOf = (entry: AtlasEntry) =>
  entry.dead || isHole(entry) ? `Now a ${entry.stage.toLowerCase()}` : entry.stage;
