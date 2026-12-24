import { useEffect, useRef, useState } from 'react';
import { dateOfWeek, plural } from '../core/format.ts';
import { stateAt } from '../core/life.ts';
import { smoothstep } from '../core/physics.ts';
import type { Engine, ScreenPlanet } from '../render/engine.ts';
import { tide } from './pull.ts';
import { hear } from './sound.ts';
import { starScene } from './soundtrack.ts';
import { prefersReducedMotion, useStore } from './store.ts';

/** How far from the edge of a planet the pointer can be, in pixels. */
const REACH = 14;
/** How long a newcomer's name stays beside its planet, in seconds of playback. */
const WELCOME = 2.6;

/** Draws one frame, and tells where the beam of a pulsar is. See Pulsar.sweep. */
type View = (delta: number) => number | undefined;

/** Owns the canvas and the playback clock. */
export function Stage() {
  const host = useRef<HTMLDivElement>(null);
  const names = useRef(new Map<string, HTMLElement>());
  const view = useRef<View | null>(null);
  const [hovered, setHovered] = useState<ScreenPlanet | null>(null);
  const [newcomers, setNewcomers] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const startWeek = useStore((s) => s.life?.history.startWeek ?? 0);

  // The clock runs on its own: without WebGL, the timeline and the text still play.
  useEffect(() => {
    let previous = performance.now();
    let frame = requestAnimationFrame(function loop(now) {
      frame = requestAnimationFrame(loop);
      // After a hidden tab or a long task, resume instead of jumping ahead.
      const delta = Math.min(0.1, (now - previous) / 1000);
      previous = now;
      const { advance, drawing, exploration, atlasOpen, pending, flight, studio } =
        useStore.getState();
      if (exploration || atlasOpen || pending) return;
      // Warm the shaders once, then leave the GPU free until the final approach.
      if (flight?.rendered && flight.approach === 0) return;
      // Do not start the story before there is something to see.
      if (
        (!studio || studio.tool === 'Cinema' || studio.tool === 'Behind the scenes') &&
        !flight &&
        (view.current || drawing !== 'ok')
      )
        advance(delta);
      const beam = view.current?.(delta);
      hear(() => starScene(useStore.getState(), beam));
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt restarts the engine
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let stop: (() => void) | undefined;
    let cancelled = false;

    // Three.js is most of the code. Load it after the page has text to show.
    import('../render/engine.ts').then(
      ({ Engine }) => {
        if (cancelled) return;
        const canvas = document.createElement('canvas');
        try {
          const engine = new Engine(canvas, { reducedMotion: prefersReducedMotion() });
          const show = createView(element, canvas, engine, {
            onHover: setHovered,
            onNewcomers: setNewcomers,
            names: names.current,
          });
          view.current = show.view;
          stop = show.stop;
        } catch (error) {
          console.error(error);
          useStore.setState({ drawing: 'unsupported' });
          return;
        }
        // Phones take the graphics card back from pages left in the background.
        canvas.addEventListener('webglcontextlost', () => setAttempt((n) => n + 1), { once: true });
      },
      () => useStore.setState({ drawing: 'failed' }),
    );
    return () => {
      cancelled = true;
      view.current = null;
      stop?.();
    };
  }, [attempt]);

  return (
    <div className="stage" ref={host} aria-hidden="true">
      {newcomers.map((login) => (
        <span
          key={login}
          className="planet-name"
          ref={(node) => {
            if (node) names.current.set(login, node);
            else names.current.delete(login);
          }}
        >
          {login}
        </span>
      ))}
      {hovered && (
        <p className="planet-card" style={{ translate: besidePlanet(hovered) }}>
          <strong>{hovered.login}</strong>
          {plural(hovered.commits, 'commit')}
          <br />
          {years(startWeek, hovered.firstWeek, hovered.lastWeek)}
        </p>
      )}
    </div>
  );
}

interface Labels {
  onHover(planet: ScreenPlanet | null): void;
  onNewcomers(logins: string[]): void;
  names: Map<string, HTMLElement>;
}

/** Puts the engine on the page, with its labels and its pointer. */
function createView(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  engine: Engine,
  labels: Labels,
): { view: View; stop: () => void } {
  host.prepend(canvas);

  let pointer: { x: number; y: number } | null = null;
  const onMove = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    pointer = { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const onLeave = () => {
    pointer = null;
  };
  let down: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('click', (e) => {
    const { intro, studio, flight, exploration } = useStore.getState();
    if (
      intro ||
      studio ||
      flight ||
      exploration ||
      !down ||
      Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6
    )
      return;
    const box = canvas.getBoundingClientRect();
    const near = nearest(
      engine.screenPlanets().filter((p) => !p.hidden),
      { x: e.clientX - box.left, y: e.clientY - box.top },
    );
    if (near) useStore.getState().openStudio('Planets', near.login);
  });
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerdown', onMove);
  canvas.addEventListener('pointerleave', onLeave);

  const resize = () => {
    if (host.clientWidth && host.clientHeight) engine.resize(host.clientWidth, host.clientHeight);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  engine.feast = tide;
  let loaded: unknown = null;
  let hovering = false;
  let welcomed = '';
  const view = (delta: number) => {
    const current = useStore.getState();
    const { intro, flight, studio } = current;
    const { life, time } = studio?.view.future ?? current;
    if (!life) return undefined;
    if (loaded !== life) {
      engine.load(life);
      loaded = life;
    }
    engine.discreet = !!intro;
    engine.render(stateAt(life, time), delta, flight?.approach, studio?.view);
    tide.shadow = engine.shadow;
    tide.tilt = engine.tilt;
    if (flight) flight.rendered = true;
    if (!canvas.dataset.ready) canvas.dataset.ready = 'true';

    const planets = studio ? [] : engine.screenPlanets().filter((planet) => !planet.hidden);
    const near = pointer && nearest(planets, pointer);
    canvas.style.cursor = near && !intro ? 'pointer' : '';
    engine.hovered = near?.login ?? null;
    if (near || hovering) labels.onHover(near);
    hovering = near !== null;

    const fresh = intro ? [] : newcomersOf(planets, time, host.clientWidth, host.clientHeight);
    const key = fresh.map((p) => p.login).join();
    if (key !== welcomed) labels.onNewcomers(fresh.map((p) => p.login));
    welcomed = key;
    for (const { login, x, y, size, arrival } of fresh) {
      const node = labels.names.get(login);
      if (!node) continue;
      const age = time - arrival;
      node.style.translate = `${x + size + 8}px ${y - 12}px`;
      node.style.opacity = String(
        smoothstep(0.1, 0.5, age) * (1 - smoothstep(WELCOME - 0.6, WELCOME, age)),
      );
    }
    return engine.beam;
  };

  const stop = () => {
    observer.disconnect();
    engine.dispose();
    canvas.remove();
    labels.onHover(null);
    labels.onNewcomers([]);
  };
  return { view, stop };
}

/** Planets that have just appeared, where a name would not cover anything. */
function newcomersOf(planets: ScreenPlanet[], time: number, width: number, height: number) {
  const kept: ScreenPlanet[] = [];
  for (const planet of planets) {
    const age = time - planet.arrival;
    if (age < 0.1 || age > WELCOME) continue;
    // Keep clear of the panel: on the left of wide screens, at the bottom of tall ones.
    const clear = width > height ? planet.x > width * 0.42 : planet.y < height * 0.42;
    if (!clear || planet.x > width - 130) continue;
    const collides = kept.some(
      (other) => Math.abs(other.x - planet.x) < 130 && Math.abs(other.y - planet.y) < 24,
    );
    if (!collides) kept.push(planet);
  }
  return kept;
}

/** Below and to the right, but never out of the window nor under the timeline. */
function besidePlanet({ x, y, size }: ScreenPlanet): string {
  const offset = size * 0.7 + 6;
  // In a translation, 100% is the size of the card itself.
  const left = `min(${x + offset}px, 100vw - 100% - 12px)`;
  const top = `min(${y + offset}px, 100dvh - 100% - 130px)`;
  return `${left} ${top}`;
}

function years(startWeek: number, first: number, last: number): string {
  const from = dateOfWeek(startWeek, first).getUTCFullYear();
  const to = dateOfWeek(startWeek, last).getUTCFullYear();
  return from === to ? `in ${from}` : `from ${from} to ${to}`;
}

function nearest(planets: ScreenPlanet[], { x, y }: { x: number; y: number }) {
  let best: ScreenPlanet | null = null;
  let distance = REACH;
  for (const planet of planets) {
    const d = Math.hypot(planet.x - x, planet.y - y) - planet.size;
    if (d < distance) {
      best = planet;
      distance = d;
    }
  }
  return best;
}
