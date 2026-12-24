import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { renderCard } from '../core/card.ts';
import { dateOfWeek, formatMass, formatMonth, plural } from '../core/format.ts';
import { buildLife, type Life, stateAt } from '../core/life.ts';
import { stageName } from '../core/narrative.ts';
import { FIRST_LIGHT } from '../core/physics.ts';
import { FINISH, pairAt, project, projectionStart, summary, threshold } from '../core/studio.ts';
import { slugOf } from '../github/atlas.ts';
import { parseRepo } from '../github/client.ts';
import { loadHistory } from '../github/source.ts';
import type { ViewOptions } from '../render/view.ts';
import { Cinema, download } from './Cinema.tsx';
import { CommitCount } from './CommitCount.tsx';
import { Encounter } from './Encounter.tsx';
import { GitHubStars } from './GitHubStars.tsx';
import { Inspector } from './Inspector.tsx';
import { SoundButton } from './SoundButton.tsx';
import { prefersReducedMotion, type Studio, type Tool, useStore } from './store.ts';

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
      {drawing !== 'ok' && tool !== 'Story' && (
        <p className="gpu">3D unavailable · WebGL 2 required</p>
      )}
      {tool === 'Compare' && <Binary life={life} view={view} companion={studio.companion} />}
      {tool === 'Planets' && <Planets life={life} studio={studio} />}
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

function Binary({ life, view, companion }: Props & { companion?: string }) {
  const atlas = useStore((s) => s.atlas);
  const left = useMemo(() => (life.hypothetical ? buildLife(life.history) : life), [life]);
  const gpu = useStore((s) => s.drawing === 'ok');
  const [query, setQuery] = useState(
    companion ?? (left.history.repo === 'torvalds/linux' ? 'react/react' : 'torvalds/linux'),
  );
  const [right, setRight] = useState<Life>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [collision, setCollision] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const reduced = prefersReducedMotion();
  async function compare(input: string) {
    request.current?.abort();
    const repo = parseRepo(input);
    setLoading(false);
    if (!repo || repo.toLowerCase() === left.history.repo.toLowerCase()) {
      setError('Choose a different owner/name or GitHub URL.');
      return;
    }
    if (!left.light) {
      setError(tooThin(left));
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setLoading(true);
    try {
      const history = await loadHistory(repo, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (history.repo.toLowerCase() === left.history.repo.toLowerCase())
        throw new Error('Choose a different repository.');
      const companion = buildLife(history);
      if (!companion.light) throw new Error(tooThin(companion));
      setRight(companion);
      setQuery(history.repo);
      setProgress(1);
      setPlaying(false);
      setCollision(null);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : 'Could not load the repository.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: load the recorded companion once on entry
  useEffect(() => {
    void compare(query);
    return () => request.current?.abort();
  }, []);
  const states = useMemo(
    () => (right ? pairAt(left, right, progress) : null),
    [left, right, progress],
  );
  const seconds = useRef(0);
  const labels = useRef<(HTMLSpanElement | null)[]>([]);
  const colliding = collision !== null && !paused && collision < FINISH;
  useLayoutEffect(() => {
    if (!states || !right) return;
    const scene = {
      kind: 'binary' as const,
      place: (index: number, x: number, y: number) => {
        const el = labels.current[index];
        if (el) el.style.transform = `translate(calc(${x}px - 50%), ${y}px)`;
      },
      states,
      other: right.history.repo,
      stars: right.history.stars,
      seconds: seconds.current,
      collision,
      falling: colliding,
    };
    view.special = scene;
  }, [view, states, right, collision, colliding]);
  const orbiting = !reduced && collision === null;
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
  if (collision !== null && states && right) {
    return (
      <Encounter
        pair={states}
        names={[left.history.repo, right.history.repo]}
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
          void compare(query);
        }}
      >
        <strong>{left.history.repo}</strong>
        <span>×</span>
        <input
          aria-label="Second repository"
          list="companions"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <datalist id="companions">
          {atlas.map((a) => (
            <option key={a.repo} value={a.repo} />
          ))}
        </datalist>
        <button type="submit">{loading ? 'Loading…' : 'Update pair'}</button>
        {error && <p role="alert">{error}</p>}
      </form>
      {gpu &&
        right &&
        [left, right].map((l, i) => (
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
      {states && right && (
        <section className="deck binary">
          <div className="pair-data">
            {states.map((s, i) => {
              const l = i ? right : left;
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
              onClick={() => {
                setPlaying(false);
                setPaused(false);
                setCollision(reduced || !gpu ? FINISH : 0);
              }}
            >
              Collide
            </button>
          </div>
          <p>Each history runs from first light to its final frame. Collisions are fictional.</p>
        </section>
      )}
    </>
  );
}

function Planets({ life, studio }: { life: Life; studio: Studio }) {
  const people = life.history.contributors;
  const [login, select] = useState(studio.login ?? people[0]?.login);
  const person = people.find((c) => c.login === login);
  const { view } = studio;
  useLayoutEffect(() => {
    if (!person) return;
    const scene = { kind: 'planet' as const, person, age: prefersReducedMotion() ? 2 : 0 };
    view.special = scene;
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      scene.age = Math.max(scene.age, (now - start) / 1000);
      if (scene.age < 2) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [view, person]);
  if (!person) return <p className="deck">No named contributors in this history.</p>;
  const month = (w: number) => formatMonth(dateOfWeek(life.history.startWeek, w));
  return (
    <section className="deck">
      <div className="buttons">
        <select
          aria-label="Contributor planet"
          value={login}
          onChange={(e) => select(e.target.value)}
        >
          {people.map((c) => (
            <option key={c.login} value={c.login}>
              @{c.login}
            </option>
          ))}
        </select>
        <a href={`https://github.com/${login}`}>GitHub ↗</a>
        <button
          className="primary"
          type="button"
          onClick={() => void useStore.getState().observe(person.login, { mode: 'galaxy' })}
        >
          Visit galaxy
        </button>
      </div>
      <p>
        {plural(person.commits, 'commit')} · {month(person.firstWeek)} – {month(person.lastWeek)} ·{' '}
        {life.history.repo}
      </p>
    </section>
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
