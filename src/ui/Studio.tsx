import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { renderCard } from '../core/card.ts';
import { dateOfWeek, formatMass, formatMonth, plural } from '../core/format.ts';
import { buildLife, type Life, stateAt } from '../core/life.ts';
import { stageName } from '../core/narrative.ts';
import { FIRST_LIGHT } from '../core/physics.ts';
import { FINISH, pairAt, project, projectionStart, summary, threshold } from '../core/studio.ts';
import { slugOf } from '../github/atlas.ts';
import { loadHistory } from '../github/source.ts';
import type { ViewOptions } from '../render/view.ts';
import { Cinema, download } from './Cinema.tsx';
import { CommitCount } from './CommitCount.tsx';
import { Duel } from './Duel.tsx';
import { Encounter } from './Encounter.tsx';
import { GitHubStars } from './GitHubStars.tsx';
import { Inspector } from './Inspector.tsx';
import { type Names, PairFields, resolvePair } from './Pair.tsx';
import { SoundButton } from './SoundButton.tsx';
import { prefersReducedMotion, type Studio, type Tool, useStore } from './store.ts';
import { Worlds } from './Worlds.tsx';

const tools: Tool[] = ['Cinema', 'Compare', 'Planets', 'Future', 'Behind the scenes', 'Story'];
export default function StudioPanel({ studio }: { studio: Studio }) {
  const ref = useRef<HTMLDialogElement>(null);
  const life = useStore((s) => s.life);
  const open = useStore((s) => s.openStudio);
  const drawing = useStore((s) => s.drawing);
  const { tool, view } = studio;
  useLayoutEffect(() => {
    const dialog = ref.current;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  if (!life) return null;
  return (
    <dialog ref={ref} className="studio" aria-label="Repository studio" onCancel={() => open(null)}>
      {tool !== 'Cinema' && (
        <header>
          <nav aria-label="Studio tools">
            {tools.map((t) => (
              <button
                type="button"
                key={t}
                aria-pressed={t === tool}
                onClick={() => {
                  if (tool !== t) open(t);
                }}
              >
                {t}
              </button>
            ))}
          </nav>
          <SoundButton />
          <button type="button" className="leave" onClick={() => open(null)}>
            Close
          </button>
        </header>
      )}
      {drawing !== 'ok' && tool !== 'Story' && (
        <p className="gpu">3D unavailable · WebGL 2 required</p>
      )}
      {tool === 'Compare' && <Binary life={life} studio={studio} />}
      {tool === 'Planets' && <Worlds life={life} studio={studio} />}
      {tool === 'Future' && <Future life={life} view={view} />}
      {tool === 'Story' && <Story life={life} />}
      {tool === 'Cinema' && <Cinema life={life} view={view} />}
      {tool === 'Behind the scenes' && <Inspector view={view} />}
    </dialog>
  );
}

interface Props {
  life: Life;
  view: ViewOptions;
}
/** Two stars can meet. A cloud of dust has no surface to collide with. */
const tooThin = ({ history }: Life) =>
  `${history.repo} is still a cloud of dust. It takes ${FIRST_LIGHT} commits to make a star.`;

const sameRepo = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function Binary({ life, studio }: { life: Life; studio: Studio }) {
  const { view, companion, encounter } = studio;
  const gpu = useStore((s) => s.drawing === 'ok');
  const [names, setNames] = useState<Names>(() => {
    const { repo } = life.history;
    return [repo, companion ?? (repo === 'torvalds/linux' ? 'react/react' : 'torvalds/linux')];
  });
  const [pair, setPair] = useState<readonly [Life, Life]>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [collision, setCollision] = useState<number | null>(null);
  const [dueling, setDueling] = useState(false);
  const [paused, setPaused] = useState(false);
  const reduced = prefersReducedMotion();
  const fall = () => {
    setPlaying(false);
    setPaused(false);
    setCollision(reduced || !gpu ? FINISH : 0);
  };
  /** Until both stars are there, the pair on screen stays. */
  async function compare(wanted: Names, film?: Studio['encounter']) {
    request.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    setError('');
    setLoading(true);
    setNames(wanted);
    const load = async (repo: string) => {
      const here = [life, ...(pair ?? [])].find((l) => sameRepo(l.history.repo, repo));
      if (here) return here.hypothetical ? buildLife(here.history) : here;
      return buildLife(await loadHistory(repo, { signal }));
    };
    try {
      const [a, b] = await resolvePair(wanted, signal);
      signal.throwIfAborted();
      const [first, second] = await Promise.all([load(a), load(b)]);
      signal.throwIfAborted();
      // A renamed repository answers to both names.
      if (sameRepo(first.history.repo, second.history.repo))
        throw new Error('Choose two different repositories.');
      for (const one of [first, second]) if (!one.light) throw new Error(tooThin(one));
      setPair([first, second]);
      // What was typed during the wait is the next pair.
      setNames((now) =>
        now[0] === wanted[0] && now[1] === wanted[1]
          ? [first.history.repo, second.history.repo]
          : now,
      );
      setProgress(1);
      setPlaying(false);
      setCollision(null);
      if (film === 'collision') fall();
      setDueling(film === 'duel');
    } catch (e) {
      if (!signal.aborted)
        setError(e instanceof Error ? e.message : 'Could not load the repositories.');
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: load the pair once on entry
  useEffect(() => {
    void compare(names, encounter);
    return () => request.current?.abort();
  }, []);
  /** The fields may name another pair than the one on screen. */
  const play = (film: 'collision' | 'duel') => {
    setPlaying(false);
    if (!pair?.every((l, i) => sameRepo(l.history.repo, names[i] ?? ''))) void compare(names, film);
    else if (film === 'duel') setDueling(true);
    else fall();
  };
  const states = useMemo(() => (pair ? pairAt(...pair, progress) : null), [pair, progress]);
  const seconds = useRef(0);
  const labels = useRef<(HTMLSpanElement | null)[]>([]);
  const colliding = collision !== null && !paused && collision < FINISH;
  useLayoutEffect(() => {
    // The duel sets its own scene.
    if (!states || !pair || dueling) return;
    const scene = {
      kind: 'binary' as const,
      place: (index: number, x: number, y: number) => {
        const el = labels.current[index];
        if (el) el.style.transform = `translate(calc(${x}px - 50%), ${y}px)`;
      },
      states,
      repos: [pair[0].history.repo, pair[1].history.repo] as const,
      stars: [pair[0].history.stars, pair[1].history.stars] as const,
      seconds: seconds.current,
      collision,
      falling: colliding,
    };
    view.special = scene;
  }, [view, states, pair, collision, colliding, dueling]);
  const orbiting = !reduced && collision === null && !dueling;
  useEffect(() => {
    if (!playing && !colliding && !orbiting) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (orbiting) {
        seconds.current += dt;
        if (view.special?.kind === 'binary') view.special.seconds = seconds.current;
      }
      if (playing) setProgress((p) => Math.min(1, p + dt / 24));
      if (colliding)
        setCollision((c) => (c === null ? null : Math.min(FINISH, c + Math.max(0, dt))));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [view, orbiting, playing, colliding]);
  useEffect(() => {
    if (progress >= 1) setPlaying(false);
  }, [progress]);
  if (dueling && pair) {
    return <Duel pair={pair} view={view} onReset={() => setDueling(false)} />;
  }
  if (collision !== null && states && pair) {
    return (
      <Encounter
        pair={states}
        names={pair.map((l) => l.history.repo)}
        time={collision}
        paused={paused}
        onSeek={(time) => {
          setCollision(time);
          setPaused(true);
        }}
        onToggle={() => {
          if (collision >= FINISH) {
            setCollision(0);
            setPaused(false);
          } else setPaused(!paused);
        }}
        onReset={() => setCollision(null)}
      />
    );
  }
  return (
    <>
      <form
        className="pair-form"
        onSubmit={(e) => {
          e.preventDefault();
          void compare(names);
        }}
      >
        <PairFields names={names} onChange={setNames} onPick={compare} />
        <button type="submit">{loading ? 'Loading…' : 'Update pair'}</button>
        {error && <p role="alert">{error}</p>}
      </form>
      {gpu &&
        pair?.map((l, i) => (
          <span
            aria-hidden="true"
            key={l.history.repo}
            className="orbital-label"
            ref={(el) => {
              labels.current[i] = el;
            }}
          >
            {l.history.repo.split('/')[1]}
          </span>
        ))}
      {states && pair && (
        <section className="deck binary">
          <div className="pair-data">
            {pair.map((l, i) => {
              const s = states[i ? 1 : 0];
              return (
                <p key={l.history.repo}>
                  <b>{l.history.repo}</b> · {formatMonth(dateOfWeek(l.history.startWeek, s.week))}
                  <br />
                  <CommitCount star={s} /> <GitHubStars count={l.history.stars} />
                  <br />
                  {stageName(l, s)} · {formatMass(s.mass)}
                </p>
              );
            })}
          </div>
          <div className="buttons">
            <button
              type="button"
              onClick={() => {
                if (progress >= 1) setProgress(0);
                setPlaying(!playing);
              }}
            >
              {playing ? 'Pause' : 'Play both'}
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step=".001"
              value={progress}
              aria-label="Shared lifetime"
              onChange={(e) => {
                setPlaying(false);
                setProgress(Number(e.target.value));
              }}
            />
            <button
              type="button"
              className="primary"
              disabled={loading}
              onClick={() => play('collision')}
            >
              Collide
            </button>
            <button type="button" disabled={loading} onClick={() => play('duel')}>
              Duel
            </button>
          </div>
          <p>Each history runs from first light to its final frame. Collisions are fictional.</p>
        </section>
      )}
    </>
  );
}

function Future({ life, view }: Props) {
  const [daily, setDaily] = useState(10);
  const [years, setYears] = useState(10);
  const model = useMemo(() => project(life, daily, years), [life, daily, years]);
  const [fraction, setFraction] = useState(1);
  const [running, setRunning] = useState(false);
  const start = projectionStart(life, model);
  const atSnapshot = fraction === 0 && !life.hypothetical;
  const scene = atSnapshot ? life : model;
  const time = atSnapshot ? life.duration : start + (model.duration - start) * fraction;
  const star = stateAt(scene, time);
  useLayoutEffect(() => {
    view.future = { life: scene, time };
  }, [scene, view, time]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setFraction((f) => Math.min(1, f + 0.003)), 40);
    return () => clearInterval(timer);
  }, [running]);
  useEffect(() => {
    if (fraction >= 1) setRunning(false);
  }, [fraction]);
  const remaining = threshold - life.history.totalCommits;
  return (
    <section className="deck side">
      <small>Simulation · {life.history.repo}</small>
      <h2>{stageName(scene, star)}</h2>
      <p>
        <CommitCount star={star} /> · {formatMass(star.mass)}
      </p>
      <label>
        Commits per day · {daily}
        <input
          min="0"
          max="150"
          type="range"
          value={daily}
          onChange={(e) => setDaily(+e.target.value)}
        />
      </label>
      <label>
        Years ahead · {years}
        <input
          min="1"
          max="50"
          type="range"
          value={years}
          onChange={(e) => setYears(+e.target.value)}
        />
      </label>
      <p>
        {remaining <= 0
          ? 'Already a black hole.'
          : daily
            ? `Black hole threshold in ${plural(Math.ceil(remaining / daily), 'day')} at this pace.`
            : life.light
              ? 'No more fuel. Watch the light fade.'
              : 'Too few commits to light up. The dust keeps drifting.'}
      </p>
      <label>
        {fraction === 0 ? 'Snapshot' : 'Simulated future'} ·{' '}
        {formatMonth(dateOfWeek(model.history.startWeek, star.week))}
        <input
          aria-label="Future timeline"
          type="range"
          min="0"
          max="1"
          step=".001"
          value={fraction}
          onChange={(e) => {
            setRunning(false);
            setFraction(+e.target.value);
          }}
        />
      </label>
      <button
        type="button"
        className="primary"
        onClick={() => {
          if (fraction >= 1) setFraction(0);
          setRunning(!running);
        }}
      >
        {running ? 'Pause' : 'Play future'}
      </button>
      {life.dead && (
        <p>
          {daily
            ? 'A fictional restart from the last snapshot.'
            : 'This project was already inactive.'}
        </p>
      )}
    </section>
  );
}

function Story({ life }: { life: Life }) {
  const { title, lines } = summary(life);
  const image = renderCard(life, { title, lines });
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const text = [life.history.repo, title, ...lines, location.href].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      window.prompt('Copy your story', text);
    }
  };
  return (
    <section className="deck story-card">
      <img
        alt={[title, ...lines].join('. ')}
        src={`data:image/svg+xml,${encodeURIComponent(image)}`}
      />
      <div className="buttons">
        <button
          type="button"
          className="primary"
          onClick={() =>
            download(
              new Blob([image], { type: 'image/svg+xml' }),
              `${slugOf(life.history.repo)}-story.svg`,
            )
          }
        >
          Save story
        </button>
        <button type="button" onClick={copy}>
          {copied ? 'Copied' : 'Copy story & link'}
        </button>
      </div>
    </section>
  );
}
