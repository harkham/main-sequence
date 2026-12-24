import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DUEL_END, duelAt, FALL, planDuel, REVEAL } from '../core/duel.ts';
import { formatMonth } from '../core/format.ts';
import type { Life } from '../core/life.ts';
import { toCss } from '../core/physics.ts';
import { starlight } from '../core/spectrum.ts';
import { pairAt } from '../core/studio.ts';
import type { ViewOptions } from '../render/view.ts';
import { FilmControls } from './Encounter.tsx';
import { prefersReducedMotion, useStore } from './store.ts';
import './duel.css';

interface Props {
  pair: readonly [Life, Life];
  view: ViewOptions;
  onReset(): void;
}

/** The light of each star. Two stars of the same colour get a bright and a deep shade of it. */
function barColors(states: ReturnType<typeof pairAt>) {
  const [a, b] = [starlight(states[0]), starlight(states[1])];
  const alike = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.35;
  return [toCss(a), alike ? `color-mix(in oklab, ${toCss(b)} 55%, #000)` : toCss(b)];
}

/** Three years of commits decide which star swallows the other one. */
export function Duel({ pair, view, onReset }: Props) {
  const plan = useMemo(() => planDuel(pair), [pair]);
  const states = useMemo(() => pairAt(...pair, 1), [pair]);
  const [time, setTime] = useState(0);
  const [paused, setPaused] = useState(prefersReducedMotion);
  const gpu = useStore((s) => s.drawing === 'ok');
  const labels = useRef<(HTMLSpanElement | null)[]>([]);
  const stage = useRef<HTMLElement>(null);
  const finished = time >= DUEL_END;
  const playing = !paused && !finished;
  const frame = useMemo(() => duelAt(plan, time), [plan, time]);
  const { beat, percent } = frame;
  const { names } = plan;
  const date = formatMonth(new Date(frame.date * 1000));
  const colors = useMemo(() => barColors(states), [states]);
  const toggle = () => {
    if (finished) setTime(0);
    setPaused(playing);
  };
  const seek = (next: number) => {
    setTime(Math.min(DUEL_END, Math.max(0, next)));
    setPaused(true);
  };

  useLayoutEffect(() => {
    view.special = {
      kind: 'binary',
      place: (index, x, y, opacity) => {
        const label = labels.current[index];
        if (!label) return;
        label.style.transform = `translate(calc(${x}px - 50%), ${y}px)`;
        label.style.opacity = opacity.toFixed(2);
      },
      states,
      repos: [pair[0].history.repo, pair[1].history.repo],
      stars: [pair[0].history.stars, pair[1].history.stars],
      seconds: Math.min(frame.time, FALL),
      collision: Math.max(0, frame.film),
      falling: playing,
      duel: { plan, frame },
    };
  }, [view, states, pair, plan, frame, playing]);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let request = requestAnimationFrame(function tick(now) {
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      setTime((t) => Math.min(DUEL_END, t + dt));
      request = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(request);
  }, [playing]);

  // The keys of a video player work as soon as the film opens.
  useLayoutEffect(() => stage.current?.focus({ preventScroll: true }), []);

  return (
    <section
      ref={stage}
      className="binary encounter tug"
      aria-label="Fictional duel"
      data-final={frame.over || undefined}
      data-hush={(!frame.over && time > REVEAL - 0.9) || undefined}
      tabIndex={-1}
      style={{ '--first': colors[0], '--second': colors[1] } as CSSProperties}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const target = event.target as HTMLElement;
        const steps: Record<string, number> = {
          ArrowLeft: time - 1,
          ArrowRight: time + 1,
          Home: 0,
          End: DUEL_END,
        };
        const next = steps[event.key];
        if (event.key === ' ' && !target.closest('button')) toggle();
        else if (next !== undefined) seek(next);
        else return;
        event.preventDefault();
      }}
    >
      <div className="encounter-title">
        <small>Fictional duel</small>
        <div>
          {pair[0].history.repo} <span>×</span> {pair[1].history.repo}
        </div>
      </div>
      {gpu &&
        names.map((name, i) => (
          <span
            aria-hidden="true"
            key={name}
            className="orbital-label"
            hidden={frame.film > 3}
            ref={(el) => {
              labels.current[i] = el;
            }}
          >
            {name}
          </span>
        ))}
      <div className="encounter-outcome" role="status">
        <small>{frame.over ? 'Winner' : date}</small>
        {/* A new text fades in: the key makes it a new element. */}
        <div key={beat.at} className="beat">
          <h2>{beat.title}</h2>
          <p>{beat.text}</p>
        </div>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a meter element cannot hold both names. */}
      <div
        className="balance"
        role="meter"
        aria-label="Balance of the pull"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent[0]}
        aria-valuetext={`${names[0]} ${percent[0]}%, ${names[1]} ${percent[1]}%`}
        data-leader={frame.lead > 0 ? 0 : frame.lead < 0 ? 1 : undefined}
      >
        <span>
          <b>{names[0]}</b> <strong>{percent[0]}%</strong>
        </span>
        <div>
          <i style={{ width: `${100 * frame.share}%` }} />
        </div>
        <span>
          <strong>{percent[1]}%</strong> <b>{names[1]}</b>
        </span>
      </div>
      <FilmControls
        film="duel"
        time={time}
        end={DUEL_END}
        paused={paused}
        moment={beat.title}
        onSeek={seek}
        onToggle={toggle}
        onReset={onReset}
      >
        {document.fullscreenEnabled && <FullscreenButton />}
      </FilmControls>
    </section>
  );
}

/** Leaves full screen with the film, if it is the film that asked for it. */
function FullscreenButton() {
  const [full, setFull] = useState(!!document.fullscreenElement);
  const asked = useRef(false);
  useEffect(() => {
    const onChange = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (asked.current && document.fullscreenElement) void document.exitFullscreen();
    };
  }, []);
  const label = full ? 'Exit fullscreen' : 'Fullscreen';
  return (
    <button
      type="button"
      className="expand"
      aria-label={label}
      title={label}
      onClick={() => {
        asked.current = !full;
        // The film already covers the page when a browser refuses.
        const change = full
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        change.catch(() => {});
      }}
    >
      <svg
        viewBox="0 0 22 22"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        aria-hidden="true"
      >
        <path
          d={
            full
              ? 'M8 3V8H3M19 8H14V3M14 19V14H19M3 14H8V19'
              : 'M3 8V3H8M14 3H19V8M19 14V19H14M8 19H3V14'
          }
        />
      </svg>
    </button>
  );
}
