import { StarIcon } from '@primer/octicons-react/StarIcon';
import {
  type CSSProperties,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { formatCount, plural } from '../core/format.ts';
import { buildLife, type Life } from '../core/life.ts';
import { portraitCaption } from '../core/narrative.ts';
import { smoothstep } from '../core/physics.ts';
import {
  dateAt,
  type ProfileStory as Film,
  GATHERED,
  isOnStage,
  profileStory,
  sceneAt,
  TITLE,
} from '../core/profile.ts';
import { replayAt } from '../core/replay.ts';
import { gazersAt, NOTICE, settledAfter } from '../core/stargazers.ts';
import type { Profile } from '../github/explore.ts';
import { loadFilm } from '../github/source.ts';
import { FilmStage } from './FilmStage.tsx';
import { StarCount } from './GitHubStars.tsx';
import { Replay } from './Replay.tsx';
import { colourOf, languageTint } from './skyMap.ts';
import { prefersReducedMotion, useStore } from './store.ts';
import './profile.css';

const utc = { timeZone: 'UTC' } as const;
const day = new Intl.DateTimeFormat('en-GB', { ...utc, dateStyle: 'medium' });
const month = new Intl.DateTimeFormat('en-GB', { ...utc, month: 'long', year: 'numeric' });

export function ProfileStory({ view }: { view: Profile }) {
  const story = useMemo(() => profileStory(view.items), [view]);
  const observe = useStore((s) => s.observe);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [time, setTime] = useState(playing ? 0 : story.duration);
  /** The exact moment, for the picture. React only follows a few times a second. */
  const elapsed = useRef(time);
  const scene = sceneAt(story, time);
  const summary = time >= story.finale + GATHERED;
  const ended = time >= story.duration;
  const counts = story.births.findLast((birth) => birth.time <= time);
  const recorded = !!view.recorded;
  const lives = useLives(view, story, elapsed, time);
  const life = scene && lives.get(scene.project.repo);
  const stars = scene?.project.stars ?? 0;
  const age = scene ? time - scene.time : 0;
  const shown = gazersAt(stars, age - NOTICE);

  function seek(value: number) {
    elapsed.current = value;
    setTime(value);
  }
  function toggle() {
    if (elapsed.current >= story.duration) seek(0);
    setPlaying((value) => !value);
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const { pending, flight, atlasOpen } = useStore.getState();
      if (event.key !== ' ' || event.repeat || pending || flight || atlasOpen) return;
      if ((event.target as HTMLElement).closest('input,button,a,dialog')) return;
      event.preventDefault();
      if (elapsed.current >= story.duration) {
        elapsed.current = 0;
        setTime(0);
      }
      setPlaying((value) => !value);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [story]);

  // In the last shot every star is within reach, but only a few have room for a name.
  const within = summary ? view.items.slice(0, 12) : scene ? [scene.project] : [];
  const accent = scene && !summary ? colourOf(scene.project) : '#aed2ff';
  const act = summary ? 'finale' : scene ? 'star' : time < TITLE + 1 ? 'title' : 'flight';
  return (
    <article className="story" data-act={act} style={{ '--accent': accent } as CSSProperties}>
      <FilmStage
        story={story}
        lives={lives}
        owner={view.target}
        elapsed={elapsed}
        time={time}
        playing={playing}
        onTime={setTime}
        onEnd={() => setPlaying(false)}
        projects={within}
        named={summary}
        onOpen={(repo) => void observe(repo, { recorded })}
      />
      <div className="opening" aria-hidden="true" style={{ opacity: titleOpacity(time) }}>
        <p>{`@${view.target}`}</p>
        <span>{span(story)}</span>
      </div>
      <section className="story-info" aria-label="Account history">
        <div className="account">
          <h1>@{view.target}</h1>
          {!summary && (
            <p className="totals">
              <span>
                <b>{formatCount(counts?.count ?? 0)}</b> / {formatCount(view.items.length)} repos
              </span>
              <span>{plural(counts?.languages ?? 0, 'language')}</span>
            </p>
          )}
          {view.recorded && <p className="partial">Demo · {view.recorded}</p>}
          {view.warning && <p className="partial">{view.warning}</p>}
        </div>
        {summary ? (
          <Recap story={story} />
        ) : scene ? (
          <div
            key={scene.time}
            className="milestone"
            data-counting={stars > 0 && age < settledAfter(stars) - 0.2}
          >
            <p className="event-kind">
              {scene.project.fork
                ? 'Repository forked'
                : scene.count === 1
                  ? 'First public repository'
                  : 'New repository'}
              <span className="when">
                {' '}
                · {scene.date === null ? 'Date unknown' : day.format(scene.date)}
              </span>
            </p>
            <button type="button" onClick={() => void observe(scene.project.repo, { recorded })}>
              {scene.project.name} <span aria-hidden="true">↗</span>
            </button>
            {life ? (
              <Replay life={life} star={replayAt(scene, life, time)} stars={stars} shown={shown} />
            ) : (
              <>
                <p className="progress-line">
                  <StarCount total={stars} shown={shown} />
                </p>
                <p className="why">{portraitCaption(scene.project)}</p>
                <p className="language">
                  {scene.project.language && (
                    <span>
                      <span className="dot" />
                      {scene.project.language}
                    </span>
                  )}
                  {scene.project.archived ? (
                    <span>Archived</span>
                  ) : (
                    scene.project.pushedAt !== null && (
                      <span>Last push {day.format(scene.project.pushedAt)}</span>
                    )
                  )}
                </p>
              </>
            )}
          </div>
        ) : (
          act === 'flight' && (
            <p className="calendar" aria-hidden="true">
              {month.format(dateAt(story, time) ?? undefined)}
            </p>
          )
        )}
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
            ) : (
              <path
                d={playing ? 'M5 4h5v16H5zm9 0h5v16h-5z' : 'M6 3l15 9L6 21Z'}
                fill="currentColor"
              />
            )}
          </svg>
        </button>
        <div
          className="story-track"
          style={{ '--position': `${(time / story.duration) * 100}%` } as CSSProperties}
        >
          <Ticks story={story} />
          <input
            type="range"
            min="0"
            max={story.duration}
            step="0.01"
            value={time}
            onChange={(e) => {
              seek(e.currentTarget.valueAsNumber);
              setPlaying(false);
            }}
            aria-label="Account timeline"
            aria-valuetext={
              summary
                ? 'Galaxy complete'
                : scene
                  ? `${scene.date ? day.format(scene.date) : ''} ${scene.project.name}`
                  : counts
                    ? 'Between two stars'
                    : 'Start'
            }
          />
        </div>
        <button
          className="quiet explore-all"
          type="button"
          onClick={() => void observe(view.target, { mode: 'galaxy', recorded })}
        >
          Explore galaxy <span aria-hidden="true">→</span>
        </button>
      </footer>
    </article>
  );
}

const titleOpacity = (time: number) =>
  smoothstep(0.15, 0.9, time) * (1 - smoothstep(TITLE + 0.2, TITLE + 1.2, time));

/** "9 public repositories · 2026", or from the first year to the last. */
function span({ births }: Film) {
  const years = births
    .flatMap(({ date }) => (date === null ? [] : [new Date(date).getUTCFullYear()]))
    .filter((_, i, all) => i === 0 || i === all.length - 1);
  const count = plural(births.length, 'public repository', 'public repositories');
  return [count, [...new Set(years)].join(' – ')].filter(Boolean).join(' · ');
}

function Recap({ story }: { story: Film }) {
  const languages = [...story.languages].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return (
    <div className="recap">
      <div className="recap-numbers">
        <p>
          <b>{formatCount(story.births.length)}</b>{' '}
          {story.births.length === 1 ? 'public repository' : 'public repositories'}
        </p>
        <p>
          <b>
            <StarIcon size={24} aria-hidden="true" />
            {formatCount(story.stars)}
          </b>{' '}
          {story.stars === 1 ? 'GitHub star' : 'GitHub stars'}
        </p>
      </div>
      <ul aria-label="Repositories by primary language">
        {languages.map(([language, count]) => (
          <li key={language}>
            <span className="dot" style={{ color: languageTint(language) }} />
            {language}
            <b>{count}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Ticks({ story }: { story: Film }) {
  return useMemo(() => {
    const visited = new Set(story.scenes.map(({ time }) => time));
    const stride = Math.ceil(story.births.length / 400);
    return (
      <div className="ticks">
        {story.births
          .filter(({ time }, i) => visited.has(time) || i % stride === 0)
          .map(({ project, time }) => (
            <i
              key={project.repo}
              style={{
                left: `${(time / story.duration) * 100}%`,
                background: colourOf(project),
                height: visited.has(time) ? '18px' : '8px',
              }}
            />
          ))}
      </div>
    );
  }, [story]);
}

/**
 * The lives of the stars the film visits, as GitHub sends them. A star never changes
 * in front of the camera: a late answer waits until the film has moved on.
 */
function useLives(view: Profile, story: Film, elapsed: RefObject<number>, time: number) {
  const idle = useStore((s) => !s.pending && !s.flight && !s.atlasOpen);
  const known = useRef(new Map<string, Life>());
  const [lives, setLives] = useState<ReadonlyMap<string, Life>>(() => new Map());

  const reveal = useCallback(() => {
    setLives((shown) => {
      const ready = story.scenes.filter(({ project: { repo } }) => {
        const life = known.current.get(repo);
        return life && shown.get(repo) !== life;
      });
      const free = ready.filter((scene) => !isOnStage(scene, elapsed.current));
      if (free.length === 0) return shown;
      const next = new Map(shown);
      for (const { project } of free) {
        const life = known.current.get(project.repo);
        if (life) next.set(project.repo, life);
      }
      return next;
    });
  }, [story, elapsed]);

  useEffect(() => {
    if (!idle) return;
    const controller = new AbortController();
    const wanted = story.scenes
      .map(({ project }) => project)
      .filter(({ repo }) => !known.current.has(repo));
    loadFilm(wanted, !!view.recorded, controller.signal, (history) => {
      const project = wanted.find((p) => p.repo.toLowerCase() === history.repo.toLowerCase());
      if (!project || controller.signal.aborted) return;
      known.current.set(project.repo, buildLife(history));
      reveal();
    }).catch((error) => {
      // The film has portraits for the stars whose commits are out of reach.
      if (!controller.signal.aborted) console.warn(error);
    });
    return () => controller.abort();
  }, [idle, story, view.recorded, reveal]);

  const beat = Math.floor(time * 2);
  // biome-ignore lint/correctness/useExhaustiveDependencies: looks again twice a second
  useEffect(reveal, [beat, reveal]);
  return lives;
}
