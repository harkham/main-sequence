import { ChevronLeftIcon, ChevronRightIcon } from '@primer/octicons-react';
import {
  type CSSProperties,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { landing, podium, portraitSize, standAt } from '../core/carousel.ts';
import { dateOfWeek, formatMonth, plural } from '../core/format.ts';
import type { Life } from '../core/life.ts';
import { planetOf } from '../core/planet.ts';
import type { SpecialView } from '../render/view.ts';
import { PlanetIcon } from './Planets.tsx';
import { prefersReducedMotion, type Studio, useStore } from './store.ts';

/** Seconds for the first planet to come close. */
const APPROACH = 2;

interface Drag {
  pointer: number;
  /** Where it started: on the page, and among the planets. */
  x: number;
  from: number;
  moved: boolean;
  last: { x: number; at: number };
  /** Pixels per millisecond. */
  speed: number;
}

/**
 * The planets of the contributors, side by side. The browser scrolls a row of names,
 * so fingers, trackpads and screen readers work as usual, and the scene follows.
 */
export function Worlds({ life, studio }: { life: Life; studio: Studio }) {
  const { repo, contributors: people, startWeek } = life.history;
  const { view } = studio;
  const first = Math.max(
    0,
    people.findIndex((c) => c.login === studio.login),
  );
  const [index, setIndex] = useState(first);
  const row = useRef<HTMLUListElement>(null);
  const scene = useRef<Extract<SpecialView, { kind: 'planets' }>>(null);
  /** Where the row is going on its own. */
  const aim = useRef<number | null>(null);
  const drag = useRef<Drag | null>(null);
  const most = Math.max(1, ...people.map((c) => c.commits));

  useLayoutEffect(() => {
    const list = row.current;
    if (!list) return;
    const shown = {
      kind: 'planets' as const,
      people,
      position: first,
      age: prefersReducedMotion() ? APPROACH : 0,
    };
    scene.current = shown;
    view.special = shown;

    const follow = () => {
      if (!list.clientWidth) return;
      shown.position = list.scrollLeft / list.clientWidth;
      for (const [i, item] of [...list.children].entries())
        (item as HTMLElement).style.setProperty('--turn', `${i - shown.position}`);
      setIndex(Math.min(people.length - 1, Math.max(0, Math.round(shown.position))));
      if (aim.current !== null && Math.abs(aim.current - shown.position) < 0.004) {
        aim.current = null;
        if (!drag.current) list.style.scrollSnapType = '';
      }
    };
    // The dialog is still closed at first. Later, the same planet stays in the middle.
    const observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = list;
      if (!width) return;
      const { x, y, radius } = podium(width, height);
      for (const [name, value] of Object.entries({ x, y, radius }))
        list.style.setProperty(`--${name}`, `${value}px`);
      const place = aim.current ?? Math.round(shown.position);
      list.scrollTo({ left: place * width, behavior: 'instant' });
      follow();
    });
    observer.observe(list);
    list.addEventListener('scroll', follow, { passive: true });

    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      shown.age = Math.max(shown.age, (now - start) / 1000);
      if (shown.age < APPROACH) frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      list.removeEventListener('scroll', follow);
    };
  }, [view, people, first]);

  const go = (to: number) => {
    const list = row.current;
    if (!list) return;
    const place = Math.min(people.length - 1, Math.max(0, to));
    const left = place * list.clientWidth;
    if (Math.abs(left - list.scrollLeft) < 1) {
      list.style.scrollSnapType = '';
      return;
    }
    aim.current = place;
    list.scrollTo({ left, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
  };
  /** From where it is going, so that two quick clicks move by two. */
  const step = (by: number) => go((aim.current ?? index) + by);

  const keys = useRef<(key: string) => boolean>(null);
  keys.current = (key) => {
    if (key === 'ArrowRight') step(1);
    else if (key === 'ArrowLeft') step(-1);
    else if (key === 'Home') go(0);
    else if (key === 'End') go(people.length - 1);
    else return false;
    return true;
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      // The slider of the volume needs its arrows.
      if (event.target instanceof HTMLInputElement) return;
      if (keys.current?.(event.key)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** Fingers already scroll the row. A mouse has to be taught. */
  const grab = (event: PointerEvent<HTMLUListElement>) => {
    const list = event.currentTarget;
    // Whoever touches the row takes over.
    aim.current = null;
    if (event.pointerType !== 'mouse') {
      list.style.scrollSnapType = '';
      return;
    }
    if (event.button || (event.target as Element).closest('a, button')) return;
    list.setPointerCapture(event.pointerId);
    list.style.scrollSnapType = 'none';
    list.scrollTo({ left: list.scrollLeft, behavior: 'instant' });
    drag.current = {
      pointer: event.pointerId,
      x: event.clientX,
      from: list.scrollLeft / list.clientWidth,
      moved: false,
      last: { x: event.clientX, at: event.timeStamp },
      speed: 0,
    };
  };
  const pull = (event: PointerEvent<HTMLUListElement>) => {
    const now = drag.current;
    if (!now || now.pointer !== event.pointerId) return;
    const list = event.currentTarget;
    const dx = event.clientX - now.x;
    if (Math.abs(dx) > 5) now.moved = true;
    if (!now.moved) return;
    list.dataset.held = '';
    const elapsed = event.timeStamp - now.last.at;
    if (elapsed > 0) {
      const speed = (event.clientX - now.last.x) / elapsed;
      now.speed += (speed - now.speed) * (1 - Math.exp(-elapsed / 40));
      now.last = { x: event.clientX, at: event.timeStamp };
    }
    list.scrollLeft = (now.from - dx / reach(list)) * list.clientWidth;
  };
  const drop = (event: PointerEvent<HTMLUListElement>) => {
    const now = drag.current;
    if (!now || now.pointer !== event.pointerId) return;
    const list = event.currentTarget;
    drag.current = null;
    delete list.dataset.held;
    const position = list.scrollLeft / list.clientWidth;
    if (now.moved) {
      // A hand that stopped before letting go throws nothing.
      const still = event.timeStamp - now.last.at > 80;
      const speed = still ? 0 : (-now.speed * 1000) / reach(list);
      go(landing(Math.round(now.from), position, speed, people.length));
      return;
    }
    // A click on a neighbour brings it closer.
    const { clientWidth: width, clientHeight: height } = list;
    const near = [-1, 1].find((by) => {
      const { x, y, radius, away } = standAt(by, width, height);
      return Math.hypot(event.clientX - x, event.clientY - y) < Math.max(44, (radius * 1.5) / away);
    });
    go(Math.round(position) + (near ?? 0));
  };

  if (!people.length) return <p className="deck">No named contributors in this history.</p>;
  const month = (w: number) => formatMonth(dateOfWeek(startWeek, w));
  return (
    <section className="worlds" aria-roledescription="carousel" aria-label="Contributor planets">
      <ul
        ref={row}
        onPointerDown={grab}
        onPointerMove={pull}
        onPointerUp={drop}
        onPointerCancel={drop}
      >
        {people.map((person, i) => (
          <li
            key={person.login}
            inert={i !== index}
            style={{ '--size': portraitSize(person.commits, most) } as CSSProperties}
          >
            <div className="world">
              <h2>{person.login}</h2>
              <p className="kind">{planetOf(person.login).name}</p>
              <p>
                <strong>{plural(person.commits, 'commit')}</strong> to {repo}
              </p>
              <p>
                {month(person.firstWeek)} – {month(person.lastWeek)}
              </p>
              <div className="buttons">
                <button
                  className="primary"
                  type="button"
                  onClick={() => void useStore.getState().observe(person.login, { mode: 'galaxy' })}
                >
                  Visit galaxy
                </button>
                <a href={`https://github.com/${person.login}`}>GitHub ↗</a>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {people.length > 1 && (
        <nav aria-label="Contributors">
          <button
            type="button"
            aria-label="Previous planet"
            aria-disabled={index === 0}
            onClick={() => step(-1)}
          >
            <ChevronLeftIcon size={20} />
          </button>
          {people.map(({ login, commits }, i) => (
            <button
              type="button"
              className="pick"
              key={login}
              title={login}
              aria-label={login}
              aria-current={i === index}
              onClick={() => go(i)}
            >
              <PlanetIcon login={login} commits={commits} most={most} portrait />
            </button>
          ))}
          <button
            type="button"
            aria-label="Next planet"
            aria-disabled={index === people.length - 1}
            onClick={() => step(1)}
          >
            <ChevronRightIcon size={20} />
          </button>
        </nav>
      )}
      <p className="sr-only" aria-live="polite">
        {people[index]?.login}, {index + 1} of {people.length}
      </p>
    </section>
  );
}

/** Pixels from one planet to the next around the middle, so that a drag holds on to it. */
function reach({ clientWidth: width, clientHeight: height }: Element) {
  return (standAt(1, width, height).x - standAt(-1, width, height).x) / 2;
}
