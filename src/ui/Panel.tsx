import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { renderCard } from '../core/card.ts';
import { captionAt, forecast, readings } from '../core/narrative.ts';
import { paceAt } from '../core/pace.ts';
import { summary } from '../core/studio.ts';
import { slugOf } from '../github/atlas.ts';
import { demoStar } from '../github/demo.ts';
import { displayRadius } from '../render/direction.ts';
import { ProgressLine } from './CommitCount.tsx';
import { usePull } from './pull.ts';
import { useStore } from './store.ts';

/** What we know about the star on stage, at the moment on screen. */
export function Panel() {
  const life = useStore((s) => s.life);
  const star = useStore((s) => s.star);
  const lostPlanets = useStore((s) => s.lostPlanets);
  const playing = useStore((s) => s.playing);
  const observe = useStore((s) => s.observe);
  const stopCommits = useStore((s) => s.stopCommits);
  const resumeCommits = useStore((s) => s.resumeCommits);
  const name = useRef<HTMLHeadingElement>(null);

  // The name swells and shrinks with the star.
  useEffect(() => {
    const element = name.current;
    if (!element || !star) return;
    const size = Math.min(1, Math.max(0, (displayRadius(star) - 0.1) / 2.3));
    element.style.setProperty('--width', `${75 + 50 * size}`);
  }, [star]);

  const studio = useStore((s) => s.studio);
  const open = useStore((s) => s.openStudio);
  usePull(studio ? null : life);

  if (!life || !star) return null;
  const { history } = life;
  const [owner = '', repo = ''] = history.repo.split('/');
  const caption = captionAt(life, star);
  const end = star.time >= life.duration ? summary(life) : null;
  const fast = playing && paceAt(life, star.time) > 2.5;
  return (
    <article className="panel">
      <p className="owner">
        <a href={`https://github.com/${history.repo}`}>{owner}</a>
        <button type="button" onClick={() => void observe(history.repo, { mode: 'map' })}>
          Code map
        </button>
        <button
          type="button"
          onClick={() => void observe(owner, { mode: 'galaxy', recorded: history === demoStar })}
        >
          Galaxy
        </button>
        <button type="button" onClick={() => open('Compare')}>
          Compare
        </button>
        <button className="studio-open" type="button" onClick={() => open('Cinema')}>
          Studio ↗
        </button>
      </p>
      {history === demoStar && <p className="eyebrow">Demo · v0.1.0</p>}
      <h1
        className="name"
        ref={name}
        aria-label={repo}
        style={{ '--length': Math.max(5, repo.length) } as CSSProperties}
      >
        {/* A black hole pulls on the letters one by one. */}
        {life.collapse
          ? [...repo].map((letter, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: letters never move
              <span key={index}>{letter}</span>
            ))
          : repo}
      </h1>
      <ProgressLine life={life} star={star} stars={history.stars} fast={fast} />
      <div className="caption">
        <h2 aria-live="polite">{caption.title}</h2>
        <p>
          {end ? (
            <>
              {end.lines[0]} {end.lines[2]}{' '}
              <button type="button" className="ending" onClick={() => open('Story')}>
                Your story ↗
              </button>
            </>
          ) : (
            caption.text
          )}
        </p>
      </div>
      <dl className="readings">
        {readings(life, star, lostPlanets).map(({ label, value, meaning }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
            {meaning && <dd className="meaning">{meaning}</dd>}
          </div>
        ))}
      </dl>
      {!life.dead && (
        <div className="fate">
          {life.hypothetical ? (
            <button type="button" className="quiet" onClick={resumeCommits}>
              Bring the commits back
            </button>
          ) : (
            <>
              <p>{forecast(life)}</p>
              {/* It shows how a star ends. A black hole is past that. */}
              {!life.collapse && (
                <button type="button" className="quiet" onClick={stopCommits}>
                  Stop all commits
                </button>
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
}

export function ShareButtons() {
  const life = useStore((s) => s.life);
  const [copied, setCopied] = useState(false);
  const exploration = useStore((s) => s.exploration);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copy this link', window.location.href);
    }
  };
  const save = () => {
    if (!life) return;
    const url = URL.createObjectURL(new Blob([renderCard(life)], { type: 'image/svg+xml' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slugOf(life.history.repo)}.svg`;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      {!exploration && life && (
        <button type="button" onClick={save} title="An SVG portrait for your README">
          Save card
        </button>
      )}
      <button type="button" onClick={copy}>
        <span aria-live="polite">{copied ? 'Link copied' : 'Copy link'}</span>
      </button>
    </>
  );
}
