import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatCount, plural } from '../core/format.ts';
import { momentAt, profileStory } from '../core/profile.ts';
import type { Profile } from '../github/explore.ts';
import { anticipate } from '../github/source.ts';
import { createShow } from '../render/profile.ts';
import { useDisc } from './GalaxyDisc.tsx';
import { colourOf, languageTint } from './skyMap.ts';
import { prefersReducedMotion, useStore } from './store.ts';
import './profile.css';

const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function ProfileStory({ view }: { view: Profile }) {
  const story = useMemo(() => profileStory(view.items), [view]);
  const observe = useStore((s) => s.observe);
  const idle = useStore((s) => !s.pending && !s.flight && !s.atlasOpen);
  const disc = useDisc(view.target);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef(new Map<string, HTMLButtonElement>());
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [time, setTime] = useState(playing ? 0 : story.duration);
  const elapsed = useRef(time);
  const painter = useRef<ReturnType<typeof createShow>>(undefined);
  const moment = momentAt(story, time);
  const current = moment?.project;
  const counts = story.events.findLast((event) => event.time <= time);
  const summary = time >= story.finale;
  const ended = time >= story.duration;
  const colours = useMemo(
    () =>
      Array.from(story.languages.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([language, count]) => ({
          language,
          count,
          colour: languageTint(language),
        })),
    [story],
  );

  useEffect(() => {
    if (!idle || view.recorded) return;
    const controller = new AbortController();
    const index = moment ? story.highlights.indexOf(moment) : 0;
    const upcoming = summary
      ? view.items.slice(0, 2)
      : story.highlights.slice(index, index + 2).map((e) => e.project);
    const timer = setTimeout(
      () =>
        void anticipate(
          upcoming.map((p) => p.repo),
          controller.signal,
          true,
        ),
      320,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [moment, story, summary, view, idle]);

  const ticks = useMemo(
    () =>
      story.events
        .filter((_, index) => index % Math.ceil(story.events.length / 400) === 0)
        .map((event) => (
          <i
            key={event.time}
            style={{
              left: `${(event.time / story.duration) * 100}%`,
              background: colourOf(event.project),
              height: event.kind === 'birth' ? '18px' : '8px',
            }}
          />
        )),
    [story],
  );
  useLayoutEffect(() => {
    const field = canvas.current;
    if (!field || !disc.current) return;
    const paint = createShow(field, disc.current, view.target, story);
    painter.current = paint;
    const resize = new ResizeObserver(() => paint?.(elapsed.current, labels.current));
    resize.observe(field);
    return () => resize.disconnect();
  }, [story, view.target, disc]);

  useLayoutEffect(() => {
    if (!playing) painter.current?.(time, labels.current);
  }, [time, playing]);

  useEffect(() => {
    if (!playing) return;
    let previous = performance.now(),
      last = 0;
    let frame = requestAnimationFrame(function tick(now) {
      const dt = Math.max(0, Math.min(0.1, (now - previous) / 1000));
      previous = now;
      const { pending, flight, atlasOpen } = useStore.getState();
      if (!pending && !flight && !atlasOpen && !document.hidden) {
        elapsed.current = Math.min(story.duration, elapsed.current + dt);
        painter.current?.(elapsed.current, labels.current);
        if (elapsed.current >= story.duration) {
          setTime(story.duration);
          setPlaying(false);
          return;
        }
        if (now - last > 50) {
          setTime(elapsed.current);
          last = now;
        }
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, story]);

  useEffect(() => {
    function playPause(event: KeyboardEvent) {
      if (
        event.key !== ' ' ||
        event.repeat ||
        (event.target as HTMLElement).closest('input,button,a,dialog')
      )
        return;
      if (
        useStore.getState().pending ||
        useStore.getState().flight ||
        useStore.getState().atlasOpen
      )
        return;
      event.preventDefault();
      if (elapsed.current >= story.duration) {
        elapsed.current = 0;
        setTime(0);
      }
      setPlaying((value) => !value);
    }
    window.addEventListener('keydown', playPause);
    return () => window.removeEventListener('keydown', playPause);
  }, [story]);

  function seek(value: number) {
    elapsed.current = value;
    setTime(value);
    setPlaying(false);
  }
  function toggle() {
    if (ended) {
      elapsed.current = 0;
      setTime(0);
    }
    setPlaying(!playing);
  }
  const names = summary ? view.items.slice(0, 12) : current ? [current] : [];
  const colour = !summary && current ? colourOf(current) : '#aed2ff';
  return (
    <article className="story" style={{ '--accent': colour } as CSSProperties}>
      <div className="scene">
        <canvas className="swirl" ref={disc} />
        <canvas className="particles" ref={canvas} />
        {names.map((project) => (
          <button
            type="button"
            className="story-star"
            data-repo={project.repo}
            key={project.repo}
            aria-label={`Open ${project.name} · Commit history`}
            ref={(node) => {
              if (node) labels.current.set(project.repo, node);
              else labels.current.delete(project.repo);
            }}
            onClick={() => void observe(project.repo, { recorded: !!view.recorded })}
            style={{ '--tint': colourOf(project), '--radius': '6px' } as CSSProperties}
          >
            <span>{project.name}</span>
          </button>
        ))}
      </div>
      <section className="story-info" aria-label="Account history">
        <p className="eyebrow">{view.warning ? 'Partial galaxy' : 'Public repositories'}</p>
        <h1>@{view.target}</h1>
        <div className="totals">
          <span>
            <b>{formatCount(counts?.count ?? 0)}</b> / {formatCount(view.items.length)} repos
          </span>
          <span>{plural(counts?.languages ?? 0, 'language')}</span>
        </div>
        {view.recorded && <p className="partial">Demo · {view.recorded}</p>}
        {view.warning && <p className="partial">{view.warning}</p>}
        {summary ? (
          <div className="recap">
            <p>
              {plural(story.stars, 'GitHub star')} across{' '}
              {plural(view.items.length, 'public repository', 'public repositories')}
            </p>
            <ul aria-label="Repositories by primary language">
              {colours.slice(0, 5).map(({ language, count, colour }) => (
                <li key={language}>
                  <span className="dot" style={{ color: colour }} />
                  {language}
                  <b>{count}</b>
                </li>
              ))}
            </ul>
          </div>
        ) : moment && current ? (
          <div key={moment.time} className="milestone">
            <p className="when">
              {moment.date !== null ? date.format(moment.date) : 'Date unknown'}
            </p>
            <p className="event-kind">
              {moment.kind === 'push'
                ? 'Last recorded push'
                : current.fork
                  ? 'Repository forked'
                  : moment.count === 1
                    ? 'First public repository'
                    : 'New repository'}
            </p>
            <button
              type="button"
              onClick={() => void observe(current.repo, { recorded: !!view.recorded })}
            >
              {current.name} <span aria-hidden="true">↗</span>
            </button>
            {current.language && (
              <p className="language">
                <span className="dot" />
                {current.language}
              </p>
            )}
          </div>
        ) : null}
      </section>
      <footer className="story-controls">
        <button
          type="button"
          className="play"
          aria-label={ended ? 'Replay' : playing ? 'Pause' : 'Play'}
          onClick={toggle}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            {ended ? (
              <path
                d="M5 11a7.5 7.5 0 1 1 1 6M5 4v7h7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              />
            ) : playing ? (
              <path d="M5 4h5v16H5zm9 0h5v16h-5z" fill="currentColor" />
            ) : (
              <path d="M6 3l15 9L6 21Z" fill="currentColor" />
            )}
          </svg>
        </button>
        <div
          className="story-track"
          style={{ '--position': `${(time / story.duration) * 100}%` } as CSSProperties}
        >
          <div className="ticks">{ticks}</div>
          <input
            type="range"
            min="0"
            max={story.duration}
            step="0.01"
            value={time}
            onChange={(e) => seek(e.currentTarget.valueAsNumber)}
            aria-label="Account timeline"
            aria-valuetext={
              summary
                ? 'Galaxy complete'
                : moment
                  ? `${moment.date ? date.format(moment.date) : ''} ${moment.project.name}`
                  : 'Start'
            }
          />
          <div className="dates">
            {[story.events[0], story.events.at(-1)].map((e, i) => (
              <span key={i === 0 ? 'start' : 'end'}>{e?.date ? date.format(e.date) : ''}</span>
            ))}
          </div>
        </div>
        <button
          className="quiet explore-all"
          type="button"
          onClick={() => void observe(view.target, { mode: 'galaxy', recorded: !!view.recorded })}
        >
          Explore galaxy <span aria-hidden="true">→</span>
        </button>
      </footer>
    </article>
  );
}
