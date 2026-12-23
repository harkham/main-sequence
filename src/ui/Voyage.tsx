import { useLayoutEffect, useRef } from 'react';
import { smoothstep } from '../core/physics.ts';
import { starCentre } from '../render/direction.ts';
import { type Beacon, type Point, starField } from '../render/voyage.ts';
import type { Flight } from './flight.ts';
import { Progress } from './Search.tsx';
import { prefersReducedMotion, useStore } from './store.ts';
import './voyage.css';

function centre(element: Element): Point {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function galaxyPoints(repo: string) {
  let from: Beacon | undefined;
  const neighbours: Beacon[] = [];
  for (const node of document.querySelectorAll<HTMLElement>(
    '.sky [data-repo], .story-star[data-repo]',
  )) {
    if (node.hidden) continue;
    const star = {
      ...centre(node),
      radius: parseFloat(node.style.getPropertyValue('--radius')),
      tint: node.style.getPropertyValue('--tint'),
    };
    if (node.dataset.repo?.toLowerCase() === repo.toLowerCase()) from = star;
    else neighbours.push(star);
  }
  return from && { from, neighbours };
}

function destination(flight: Flight) {
  if (flight.mode === 'map') {
    const map = document.querySelector('[data-view="map"] .sky');
    return map && centre(map);
  }
  const stage = document.querySelector('.stage')?.getBoundingClientRect();
  if (!stage?.width) return null;
  const focus = starCentre(stage.width, stage.height);
  return { x: stage.left + focus.x, y: stage.top + focus.y };
}

export function Voyage({ flight }: { flight: Flight }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useStore((s) => s.pending);
  const skip = useStore((s) => s.finishFlight);
  const cancel = useStore((s) => s.cancel);

  useLayoutEffect(() => {
    const layer = dialog.current;
    const element = canvas.current;
    if (!layer || !element) return;
    layer.showModal();
    let frame = 0;
    let previous = performance.now(),
      seconds = 0;
    const middle = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    let disc = galaxyPoints(flight.repo) ?? {
      from: { ...middle, radius: 5, tint: '#97ceff' },
      neighbours: [],
    };
    let to = destination(flight) ?? middle;
    let measured = false;
    const resize = () => {
      measured = false;
    };
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', skip);
    try {
      const draw = starField(element, flight.repo);
      const tick = (now: number) => {
        try {
          const state = useStore.getState();
          if (state.flight !== flight) return;
          const dt = Math.max(0, Math.min(0.25, (now - previous) / 1000));
          previous = now;
          seconds += dt;
          const needsFrame = !flight.returning && flight.mode === 'repo' && state.drawing === 'ok';
          const p = flight.advance(dt, !!state.pending, needsFrame);
          if (p >= 1 || prefersReducedMotion()) return skip();
          // The destination mounts under the opaque sky. On the way back,
          // wait for the galaxy's ResizeObserver to place its stars.
          if (!measured && !state.pending) {
            if (flight.returning) {
              const points = galaxyPoints(flight.repo);
              if (points) disc = points;
              measured = !!points;
            } else {
              const focus = destination(flight);
              if (focus) to = focus;
              measured = !!focus;
            }
          }
          const appear = smoothstep(0, 0.22, p);
          const fade = 1 - smoothstep(0.71, 1, p);
          layer.style.opacity = String(appear * fade);
          layer.style.setProperty(
            '--caption',
            String(smoothstep(0.12, 0.27, p) * (1 - smoothstep(0.59, 0.71, p))),
          );
          draw(flight.returning ? 1 - p : p, seconds, disc.from, to, disc.neighbours);
          frame = requestAnimationFrame(tick);
        } catch (error) {
          console.warn(error);
          skip();
        }
      };
      frame = requestAnimationFrame(tick);
    } catch (error) {
      console.warn(error);
      skip();
    }
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', skip);
      layer.close();
    };
  }, [flight, skip]);

  const owner = flight.repo.split('/')[0];
  return (
    <dialog
      className="voyage"
      ref={dialog}
      onCancel={pending ? cancel : skip}
      aria-labelledby="destination-title"
    >
      <canvas ref={canvas} />
      <div className="flight-caption">
        <p className="eyebrow">
          {flight.returning
            ? 'Returning to galaxy'
            : flight.mode === 'repo'
              ? 'Commit history'
              : 'Code map'}
        </p>
        <h2 id="destination-title">{flight.returning ? `@${owner}` : flight.repo}</h2>
        <div role="status">{pending && <Progress key={pending.retryAt} pending={pending} />}</div>
      </div>
      <div className="flight-controls">
        {pending && (
          <button className="quiet" type="button" onClick={cancel}>
            Cancel
          </button>
        )}
        <button className="quiet" type="button" onClick={skip}>
          Skip flight
        </button>
      </div>
    </dialog>
  );
}
