import { useEffect, useRef, useState } from 'react';
import { dateOfWeek, plural } from '../core/format.ts';
import { stateAt } from '../core/life.ts';
import type { Engine, ScreenPlanet } from '../render/engine.ts';
import { type Box, nameTop, placeNames, type Side } from './labels.ts';
import { tide } from './pull.ts';
import { hear } from './sound.ts';
import { starScene } from './soundtrack.ts';
import { prefersReducedMotion, useStore } from './store.ts';

/** How far from the edge of a planet the pointer can be, in pixels. */
const REACH = 14;

/** Draws one frame, and tells where the beam of a pulsar is. See Pulsar.sweep. */
type View = (delta: number) => number | undefined;

/** Owns the canvas and the playback clock. */
export function Stage() {
  const host = useRef<HTMLDivElement>(null);
  const names = useRef(new Map<string, Name>());
  const view = useRef<View | null>(null);
  const [hovered, setHovered] = useState<ScreenPlanet | null>(null);
  const [named, setNamed] = useState<string[]>([]);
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
      if ((!studio || studio.tool === 'Cinema') && !flight && (view.current || drawing !== 'ok'))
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
            onNamed: setNamed,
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
      {named.map((login) => (
        <span
          key={login}
          className="planet-name"
          ref={(node) => {
            // Called again on every render: a name that is there keeps its opacity.
            if (node && names.current.get(login)?.node !== node)
              names.current.set(login, {
                node,
                width: node.offsetWidth,
                opacity: 0,
                side: 'above',
              });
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

/** The name above a planet. Its width is read once, not on every frame. */
interface Name {
  node: HTMLElement;
  width: number;
  opacity: number;
  side: Side;
}

interface Labels {
  onHover(planet: ScreenPlanet | null): void;
  onNamed(logins: string[]): void;
  names: Map<string, Name>;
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
  let listed = '';
  let page = survey(host);
  let surveyed = 0;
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
    const photo = studio?.view.photo;
    if (studio && photo) {
      studio.view.photo = undefined;
      engine.photograph(stateAt(life, life.duration), photo);
    }
    engine.render(stateAt(life, time), delta, flight?.approach, studio?.view);
    tide.shadow = engine.shadow;
    tide.tilt = engine.tilt;
    if (flight) flight.rendered = true;
    if (!canvas.dataset.ready) canvas.dataset.ready = 'true';

    const planets = studio ? [] : engine.screenPlanets().filter((planet) => !planet.hidden);
    const near = pointer && nearest(planets, pointer);
    canvas.style.cursor = near && !intro ? 'pointer' : '';
    engine.hovered = near?.login ?? current.pointed;
    if (near || hovering) labels.onHover(near);
    hovering = near !== null;

    const named = intro || studio ? [] : engine.screenPlanets();
    const key = named.map((p) => p.login).join();
    if (key !== listed) labels.onNamed(named.map((p) => p.login));
    listed = key;
    if (!named.length) return engine.beam;
    if (performance.now() - surveyed > 500) {
      page = survey(host);
      surveyed = performance.now();
    }
    // The card of a planet under the pointer already says its name.
    const plates = placeNames(
      named
        .filter((p) => !p.hidden && p.login !== near?.login && time - p.arrival > 0.1)
        .map((p) => {
          const name = labels.names.get(p.login);
          return { ...p, width: name?.width ?? 0, side: name?.opacity ? name.side : null };
        }),
      page.sky,
      page.texts,
    );
    for (const { login, x, y, size } of named) {
      const name = labels.names.get(login);
      if (!name) continue;
      const plate = plates.get(login);
      // It fades out before it changes sides.
      if (plate && name.opacity < 0.02) name.side = plate.side;
      const wanted = plate?.side === name.side ? 1 : 0;
      name.opacity += (wanted - name.opacity) * (1 - Math.exp(-delta * 7));
      if (!wanted && name.opacity < 0.01) name.opacity = 0;
      const left = plate?.x ?? x - name.width / 2;
      const top = nameTop({ y, size }, name.side);
      name.node.style.translate = `${left}px ${top}px`;
      name.node.style.opacity = name.opacity.toFixed(3);
    }
    return engine.beam;
  };

  const stop = () => {
    observer.disconnect();
    engine.dispose();
    canvas.remove();
    labels.onHover(null);
    labels.onNamed([]);
  };
  return { view, stop };
}

const TEXTS =
  '.owner > *, .name, .progress-line > *, .readings :is(dt, dd), .planets > *, .fate > *, .hole-size';
/** These are whole blocks: a drawing, or a text with a background. */
const PLATES = '.modes > button, .caption';

/** The sky between the masthead and the timeline, and the texts in front of it. */
function survey(host: HTMLElement): { sky: Box; texts: Box[] } {
  const stage = host.getBoundingClientRect();
  const inside = ({ left, top, width, height }: DOMRect): Box => ({
    x: left - stage.left,
    y: top - stage.top,
    width,
    height,
  });
  const boxOf = (element: Element) => inside(element.getBoundingClientRect());
  /** Line by line: a paragraph leaves some sky after its last word. */
  const linesOf = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return [...range.getClientRects()].map(inside);
  };
  const edge = (selector: string) => {
    const element = document.querySelector(selector);
    return element && boxOf(element);
  };
  const above = edge('.masthead');
  const top = above ? above.y + above.height : 0;
  const bottom = edge('.timeline')?.y ?? stage.height;
  // On a tall screen the panel is one block of text, with no sky in it.
  const texts =
    stage.width > stage.height
      ? [
          ...[...document.querySelectorAll(TEXTS)].flatMap(linesOf),
          ...[...document.querySelectorAll(PLATES)].map(boxOf),
        ]
      : [...document.querySelectorAll('.panel, .hole-size')].map(boxOf);
  return {
    sky: { x: 8, y: top, width: stage.width - 16, height: bottom - top },
    texts: texts.filter((box) => box.width > 1),
  };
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
