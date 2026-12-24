import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DUEL_END, duelAt, planDuel, REVEAL } from '../core/duel.ts';
import { formatMonth } from '../core/format.ts';
import type { Life } from '../core/life.ts';
import type { ViewOptions } from '../render/view.ts';
import { useAwake } from './Cinema.tsx';
import { DuelSky } from './DuelSky.tsx';
import { SoundButton } from './SoundButton.tsx';
import { prefersReducedMotion, useStore } from './store.ts';
import './duel.css';

interface Props {
  pair: readonly [Life, Life];
  view: ViewOptions;
  onReset(): void;
}

export function Duel({ pair, view, onReset }: Props) {
  const plan = useMemo(() => planDuel(pair), [pair]);
  const [time, setTime] = useState(0);
  const [paused, setPaused] = useState(prefersReducedMotion);
  const [full, setFull] = useState(!!document.fullscreenElement);
  const fallback = useStore((s) => s.drawing !== 'ok');
  const awake = useAwake(true);
  const stage = useRef<HTMLElement>(null);
  const ownsFullscreen = useRef(false);
  const finished = time >= DUEL_END;
  const playing = !paused && !finished;
  const frame = useMemo(() => duelAt(plan, time), [plan, time]);
  const label = finished ? 'Replay duel' : playing ? 'Pause duel' : 'Play duel';
  const date = formatMonth(new Date(frame.date * 1000));
  const repos = pair.map((l) => l.history.repo);
  const short = repos.map((repo) => repo.split('/')[1]);
  const names = short[0] === short[1] ? repos : short;
  const toggle = () => {
    if (finished) setTime(0);
    setPaused(playing);
  };
  useLayoutEffect(() => {
    view.duel = frame;
    return () => {
      view.duel = undefined;
    };
  }, [view, frame]);

  useLayoutEffect(() => {
    stage.current?.focus({ preventScroll: true });
    const change = () => {
      setFull(!!document.fullscreenElement);
      if (!document.fullscreenElement) ownsFullscreen.current = false;
    };
    document.addEventListener('fullscreenchange', change);
    return () => {
      document.removeEventListener('fullscreenchange', change);
      if (ownsFullscreen.current && document.fullscreenElement) void document.exitFullscreen();
    };
  }, []);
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

  async function expand() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        ownsFullscreen.current = true;
        if (!stage.current && document.fullscreenElement) await document.exitFullscreen();
      }
    } catch {
      /* The dialog already covers the viewport. */
    }
  }
  const fullscreen = full ? 'Exit fullscreen' : 'Fullscreen';
  return (
    <section
      ref={stage}
      className="cinema orbital-duel"
      data-awake={awake || !playing}
      aria-label="Orbital duel"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
        const target = event.target as HTMLElement;
        if (event.key === ' ' && !target.closest('button')) {
          event.preventDefault();
          toggle();
        }
        if (event.key.toLowerCase() === 'f' && document.fullscreenEnabled) void expand();
        if (target.closest('.volume')) return;
        const keys: Record<string, number> = {
          ArrowLeft: time - 1,
          ArrowRight: time + 1,
          Home: 0,
          End: DUEL_END,
        };
        const next = keys[event.key];
        if (next !== undefined) {
          event.preventDefault();
          setTime(Math.min(DUEL_END, Math.max(0, next)));
          setPaused(true);
        }
      }}
    >
      {fallback && <DuelSky frame={frame} />}
      <div className="duel-names">
        <span title={repos[0]}>{names[0]}</span>
        <i>×</i>
        <span title={repos[1]}>{names[1]}</span>
      </div>
      <div role="status" className="duel-result">
        {time >= REVEAL &&
          (plan.winner === null ? (
            <h2>Draw</h2>
          ) : (
            <>
              <small>Winner</small>
              <h2>{names[plan.winner]}</h2>
            </>
          ))}
      </div>
      <div className="cinema-bar">
        <button type="button" aria-label={label} title={label} onClick={toggle}>
          <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path
              d={
                finished
                  ? 'M2 1v7h7L6 5a6.3 6.3 0 1 1-2 7H1a9.1 9.1 0 1 0 3-9Z'
                  : playing
                    ? 'M4 3H8V17H4ZM12 3H16V17H12Z'
                    : 'M5 2L18 10 5 18Z'
              }
            />
          </svg>
        </button>
        <time>{date}</time>
        <input
          type="range"
          min="0"
          max={DUEL_END}
          step=".05"
          value={time}
          aria-label="Duel timeline"
          aria-valuetext={`${time.toFixed(1)} seconds · ${date}`}
          onChange={(event) => {
            setTime(event.currentTarget.valueAsNumber);
            setPaused(true);
          }}
          style={{ backgroundSize: `${(100 * time) / DUEL_END}% 2px,100% 2px` }}
        />
        <SoundButton />
        {document.fullscreenEnabled && (
          <button type="button" aria-label={fullscreen} title={fullscreen} onClick={expand}>
            <svg
              viewBox="0 0 22 22"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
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
        )}
        <button type="button" aria-label="Reset orbits" title="Reset orbits" onClick={onReset}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" />
          </svg>
        </button>
      </div>
    </section>
  );
}
