import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { dateOfWeek, formatMonth } from '../core/format.ts';
import { BIRTH, BURN, hasEpilogue } from '../core/life.ts';
import { stageName } from '../core/narrative.ts';
import { toCss } from '../core/physics.ts';
import { spectrum, yearTicks } from '../core/spectrum.ts';
import { useStore } from './store.ts';

/** Room to keep for a year, and for the label of the epilogue, in pixels. */
const YEAR_WIDTH = 48;
const AFTER_WIDTH = 148;

export function Timeline() {
  const life = useStore((s) => s.life);
  const star = useStore((s) => s.star);
  const playing = useStore((s) => s.playing);
  const toggle = useStore((s) => s.toggle);
  const seek = useStore((s) => s.seek);
  const band = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = band.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!canvas.current || !context || !life || width === 0) return;
    const columns = Math.round(width * Math.min(2, window.devicePixelRatio));
    canvas.current.width = columns;
    canvas.current.height = 1;
    const colors = spectrum(life, columns);
    for (let x = 0; x < columns; x++) {
      const i = x * 3;
      context.fillStyle = toCss([colors[i] ?? 0, colors[i + 1] ?? 0, colors[i + 2] ?? 0]);
      context.fillRect(x, 0, 1, 1);
    }
  }, [life, width]);

  // The playhead moves on every frame, so it bypasses React.
  useEffect(() => {
    const place = () => {
      const { life, time } = useStore.getState();
      if (life) band.current?.style.setProperty('--progress', String(time / life.duration));
    };
    place();
    return useStore.subscribe(place);
  }, []);

  if (!life || !star) return null;

  const scrub = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    seek(((event.clientX - box.left) / box.width) * life.duration);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const { time } = useStore.getState();
    const steps: Record<string, number> = {
      ArrowLeft: time - 0.5,
      ArrowDown: time - 0.5,
      ArrowRight: time + 0.5,
      ArrowUp: time + 0.5,
      PageDown: time - 4,
      PageUp: time + 4,
      Home: 0,
      End: life.duration,
    };
    const target = steps[event.key];
    if (target === undefined) return;
    event.preventDefault();
    seek(target);
  };

  const percent = (at: number) => `${(at / life.duration) * 100}%`;
  // What follows the last commit has its own label, kept inside narrow screens.
  const after = Math.min(((BIRTH + BURN) / life.duration) * width, width - AFTER_WIDTH);
  const years = yearTicks(life, Math.max(2, Math.floor(width / 90))).filter(
    (tick) => !hasEpilogue(life) || (tick.at / life.duration) * width < after - YEAR_WIDTH,
  );
  const date = formatMonth(dateOfWeek(life.history.startWeek, star.week));
  const ended = star.time >= life.duration;
  const label = playing ? 'Pause' : ended ? 'Play again' : 'Play';

  return (
    <section className="timeline" aria-label="Timeline">
      <button type="button" className="play" onClick={toggle} aria-label={label} title={label}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {playing ? (
            <path d="M8 5.5v13M16 5.5v13" stroke="currentColor" strokeWidth="4" />
          ) : ended ? (
            <path
              d="M17.6 7.2A7.4 7.4 0 1 0 19.4 12M18.6 3v5h-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
            />
          ) : (
            <path d="M8 4.8v14.4L19.5 12z" fill="currentColor" />
          )}
        </svg>
      </button>
      <div className="track">
        <div
          className="band"
          ref={band}
          role="slider"
          tabIndex={0}
          aria-label="Moment in the life of the star"
          aria-valuemin={0}
          aria-valuemax={Math.round(life.duration)}
          aria-valuenow={Math.round(star.time)}
          aria-valuetext={`${date}, ${stageName(life, star)}`}
          onKeyDown={onKeyDown}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            scrub(event);
          }}
          onPointerMove={(event) => event.buttons === 1 && scrub(event)}
        >
          <canvas ref={canvas} />
          <div className="unseen" />
          <div className="playhead" />
        </div>
        <div className="events">
          {life.events.map((event) => (
            <button
              type="button"
              key={`${event.kind}${event.week}`}
              style={
                { left: percent(event.at), '--share': event.at / life.duration } as CSSProperties
              }
              onClick={() => seek(event.at + 0.05)}
              aria-label={`Go to: ${event.title}`}
            >
              <span>{event.title}</span>
            </button>
          ))}
        </div>
        <div className="years" aria-hidden="true">
          {years.map((tick) => (
            <span key={tick.label} style={{ left: `min(${percent(tick.at)}, 100% - 4ch)` }}>
              {tick.label}
            </span>
          ))}
          {hasEpilogue(life) && (
            <span className="after" style={{ left: after }}>
              {life.hypothetical ? 'If it all stopped' : 'After the last commit'}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
