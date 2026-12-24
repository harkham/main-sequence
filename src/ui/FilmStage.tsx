import { type CSSProperties, type RefObject, useEffect, useRef, useState } from 'react';
import type { Life } from '../core/life.ts';
import type { ProfileStory } from '../core/profile.ts';
import type { Project } from '../github/explore.ts';
import type { Film, Spot } from '../render/film.ts';
import { useDisc } from './GalaxyDisc.tsx';
import { colourOf } from './skyMap.ts';
import { hear } from './sound.ts';
import { filmScene } from './soundtrack.ts';
import { prefersReducedMotion, useStore } from './store.ts';

interface Props {
  story: ProfileStory;
  lives: ReadonlyMap<string, Life>;
  owner: string;
  /** Playback time. This component moves it, and tells React now and then. */
  elapsed: RefObject<number>;
  time: number;
  playing: boolean;
  onTime(time: number): void;
  onEnd(): void;
  /** Stars that can be opened, and whether their name is written beside them. */
  projects: Project[];
  named: boolean;
  onOpen(repo: string): void;
}

/** Owns the canvas of the film and its clock. */
export function FilmStage(props: Props) {
  const { story, owner, projects, onOpen } = props;
  const host = useRef<HTMLDivElement>(null);
  const film = useRef<Film | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const [state, setState] = useState<'loading' | 'ready' | 'flat'>('loading');
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ ...props, state });
  latest.current = { ...props, state };

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt restarts the film
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let cancelled = false;
    let stop: (() => void) | undefined;
    const canvas = document.createElement('canvas');
    import('../render/film.ts')
      .then(({ Film }) => {
        if (cancelled) return;
        const show = new Film(canvas, story, owner, { reducedMotion: prefersReducedMotion() });
        const resize = () => {
          if (element.clientWidth && element.clientHeight)
            show.resize(element.clientWidth, element.clientHeight);
        };
        const observer = new ResizeObserver(resize);
        stop = () => {
          film.current = null;
          observer.disconnect();
          show.dispose();
          canvas.remove();
        };
        resize();
        observer.observe(element);
        show.warmUp();
        element.prepend(canvas);
        canvas.addEventListener('webglcontextlost', () => setAttempt((n) => n + 1), { once: true });
        film.current = show;
        setState('ready');
      })
      .catch((error) => {
        if (cancelled) return;
        // Without WebGL, the timeline and the text play over a flat galaxy.
        console.warn(error);
        setState('flat');
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [story, owner, attempt]);

  useEffect(() => {
    let previous = performance.now();
    let told = 0;
    let drawn: string | null = null;
    let frame = requestAnimationFrame(function tick(now) {
      frame = requestAnimationFrame(tick);
      // After a hidden tab or a long task, resume instead of jumping ahead.
      const delta = Math.max(0, Math.min(0.1, (now - previous) / 1000));
      previous = now;
      const { playing, elapsed, onTime, onEnd, named, state, lives } = latest.current;
      const { pending, flight, atlasOpen } = useStore.getState();
      if (state === 'loading' || pending || flight || atlasOpen || document.hidden) return;
      if (playing) {
        elapsed.current = Math.min(story.duration, elapsed.current + delta);
        const ended = elapsed.current >= story.duration;
        if (ended || now - told > 50) {
          told = now;
          onTime(elapsed.current);
        }
        if (ended) onEnd();
      }
      hear(() => filmScene(owner, story, lives, elapsed.current, playing, film.current?.beam));
      const box = host.current;
      if (!box) return;
      // Someone who asked for less motion gets a still picture.
      const picture = `${elapsed.current} ${box.clientWidth} ${box.clientHeight} ${buttons.current.size} ${lives.size} ${state}`;
      if (prefersReducedMotion() && picture === drawn) return;
      drawn = picture;
      if (film.current) film.current.lives = lives;
      film.current?.render(elapsed.current, delta);
      place(buttons.current, box, named, (repo) =>
        film.current ? film.current.locate(repo) : flatSpot(story, repo, box),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [story, owner]);

  return (
    <div className="scene" ref={host} data-state={state}>
      {state === 'flat' && <FlatGalaxy owner={owner} />}
      {projects.map((project) => (
        <button
          type="button"
          className="story-star"
          data-repo={project.repo}
          key={project.repo}
          aria-label={`Open ${project.name} · Commit history`}
          ref={(node) => {
            if (node) buttons.current.set(project.repo, node);
            else buttons.current.delete(project.repo);
          }}
          onClick={() => onOpen(project.repo)}
          style={{ '--tint': colourOf(project), '--radius': '6px' } as CSSProperties}
        >
          <span>{project.name}</span>
        </button>
      ))}
    </div>
  );
}

function FlatGalaxy({ owner }: { owner: string }) {
  return <canvas className="swirl" ref={useDisc(owner)} />;
}

function flatSpot({ births }: ProfileStory, repo: string, box: HTMLElement): Spot | null {
  const index = births.findIndex(({ project }) => project.repo === repo);
  if (index < 0) return null;
  const wide = box.clientWidth > box.clientHeight;
  const radius = Math.sqrt((index + 1) / births.length) * 0.3;
  const angle = index * 2.4;
  const reach = Math.min(box.clientWidth, box.clientHeight);
  return {
    x: box.clientWidth * (wide ? 0.67 : 0.5) + radius * reach * Math.cos(angle) * 1.2,
    y: box.clientHeight * (wide ? 0.46 : 0.36) + radius * reach * Math.sin(angle),
    size: 5,
  };
}

/** Moves the buttons onto their stars, and shows the names that have enough room. */
function place(
  buttons: Map<string, HTMLButtonElement>,
  box: HTMLElement,
  named: boolean,
  locate: (repo: string) => Spot | null,
) {
  const { clientWidth: width, clientHeight: height } = box;
  const compact = width < 760;
  const taken: Spot[] = [];
  for (const [repo, button] of buttons) {
    const spot = locate(repo);
    button.hidden = !spot;
    if (!spot) continue;
    const { x, y } = spot;
    const size = Math.max(44, Math.min(height * 0.7, spot.size * 2.1));
    button.style.width = button.style.height = `${size}px`;
    button.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
    const clear =
      named &&
      y > 130 &&
      y < height - (compact ? 230 : 125) &&
      x > (compact ? 40 : width * 0.3) &&
      x < width - (compact ? 56 : 70) &&
      !taken.some((other) => Math.abs(x - other.x) < 130 && Math.abs(y - other.y) < 34);
    button.dataset.label = String(clear);
    if (clear) taken.push(spot);
  }
}
