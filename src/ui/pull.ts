import { useEffect } from 'react';
import { CLEAR, hasEpilogue, type Life, type StarState, stateAt } from '../core/life.ts';
import { clamp, lerp, smoothstep } from '../core/physics.ts';
import { starCentre } from '../render/direction.ts';
import { prefersReducedMotion, useStore } from './store.ts';

/** Solar masses from which the page feels the black hole, and at which it barely holds on. */
const FELT = 15;
const FIERCE = 110;

/** 0 to 1: how hard a black hole pulls on the page. */
export function gripOf(star: StarState | null): number {
  if (star?.remnant !== 'black-hole') return 0;
  const weight = clamp((star.mass - FELT) / (FIERCE - FELT)) ** 0.7;
  return weight * smoothstep(5, 9, star.ejecta) * clamp(star.accretion * 1.6);
}

/** Seconds between two moments when something almost lets go. */
const STRUGGLE = 4.2;

/**
 * 0 to 1: how far something has slipped. It loses ground little by little, then
 * pulls itself back with a jerk. `phase` keeps the page from doing it in step.
 */
export function slipAt(seconds: number, phase: number): number {
  const t = (((seconds / STRUGGLE + phase) % 1) + 1) % 1;
  if (t < 0.82) return 0.25 + 0.75 * (t / 0.82) ** 2.2;
  const back = (t - 0.82) / 0.18;
  return 0.25 + 0.75 * Math.exp(-6 * back) * Math.cos(back * 11) * (1 - back);
}

/** The golden ratio never lets two neighbours slip together. */
const phaseOf = (index: number) => (index * 0.618) % 1;

/** Solar masses from which a hole does more than pull, and at which nothing resists. */
const HUNGRY = 20;
const INSATIABLE = 105;
/** What is left to eat when the playback ends: the timeline, and what drives it. */
const DESSERT = 0.2;

/** 0 to 1: the share of the page that a black hole of this mass can swallow. */
export const appetiteOf = (mass: number) => clamp((mass - HUNGRY) / (INSATIABLE - HUNGRY)) ** 0.6;

/** The share it will have swallowed in the end. One that nobody feeds eats nothing. */
export function mealOf(life: Life): number {
  if (!life.collapse || hasEpilogue(life)) return 0;
  return appetiteOf(stateAt(life, life.duration).mass);
}

/** How long each thing takes to fall, as a share of the page. */
const FALL = 0.16;

/**
 * 0 to 1: how far something has fallen. `turn` is its place in the queue, from 0
 * to 1. What the hole will never finish holds on instead of hanging half-way.
 */
export function fallAt(eaten: number, turn: number, meal: number): number {
  const from = turn * (1 - FALL);
  if (from + FALL > meal + 1e-6) return 0;
  return clamp((eaten - from) / FALL) ** 2.2;
}

interface Held {
  element: HTMLElement;
  /** From here to the hole, in pixels, and the same as a direction. */
  dx: number;
  dy: number;
  x: number;
  y: number;
  /** 0 to 1: how close it is. */
  near: number;
  phase: number;
  /** For a letter of the name, its place in the word, up to 1. Otherwise 0. */
  rank: number;
  turn: number;
}

/** The text goes first, then the navigation, and what controls the playback goes last. */
const COURSES = [
  '.owner > *, .name > span, .caption > *, .readings > div, .date, .fate > *',
  '.masthead > :not(nav), .masthead nav > button',
  '.hole-size, .timeline > *',
];
const SERVED = [0, 0.6, 0.88, 1];

/** Where everything is when nothing pulls on it. */
function measure(): Held[] {
  const stage = document.querySelector('.stage')?.getBoundingClientRect();
  if (!stage) return [];
  const hole = starCentre(stage.width, stage.height);
  const reach = Math.hypot(stage.width, stage.height);
  const all: Held[] = [];
  for (const [course, selector] of COURSES.entries()) {
    const held = [...document.querySelectorAll<HTMLElement>(selector)].map((element, index) => {
      element.style.transform = '';
      const box = element.getBoundingClientRect();
      const dx = stage.left + hole.x - (box.left + box.width / 2);
      const dy = stage.top + hole.y - (box.top + box.height / 2);
      const distance = Math.hypot(dx, dy) || 1;
      const siblings = element.parentElement;
      const place = siblings ? [...siblings.children].indexOf(element) : 0;
      return {
        element,
        dx,
        dy,
        x: dx / distance,
        y: dy / distance,
        near: clamp(1.25 - (1.5 * distance) / reach),
        phase: phaseOf(index),
        rank: siblings?.className === 'name' ? (place + 1) / siblings.children.length : 0,
        turn: 0,
      };
    });
    // The closest things fall first.
    const [from = 0, to = 1] = SERVED.slice(course);
    const queue = held.toSorted((a, b) => b.near - a.near || b.rank - a.rank);
    for (const [index, item] of queue.entries()) {
      item.turn = lerp(from, to, index / Math.max(1, queue.length - 1));
    }
    all.push(...held);
  }
  return all;
}

const clear = ({ element }: Held) => {
  element.style.transform = '';
  element.style.opacity = '';
  element.style.pointerEvents = '';
};

/** Seconds without a movement after which nobody seems to need the page. */
const IDLE = 5;

/**
 * Past a certain size, a black hole pulls on the text of the page, which holds on
 * as best it can. During the playback the hole wins, little by little. The bigger it
 * is, the more it takes, and next to the biggest ones nothing is left. The page comes back with a button, the Escape key, or the
 * focus of the keyboard.
 *
 * Everything calms down under the pointer, so that a button never runs away, and
 * nothing moves for people who asked for less motion.
 */
export function usePull(life: Life | null) {
  useEffect(() => {
    if (!life || prefersReducedMotion()) return;
    const meal = mealOf(life);
    let held: Held[] = [];
    let measured = 0;
    let calm = 0;
    let eaten = 0;
    let feasting = false;
    let last = 0;
    let active = 0;
    let previous = performance.now();

    const letGo = () => {
      for (const item of held) clear(item);
      held = [];
    };
    const forget = () => {
      measured = 0;
    };
    const stir = () => {
      active = performance.now();
    };
    const onKey = (event: KeyboardEvent) => {
      stir();
      if (event.key === 'Escape' && eaten > 0) useStore.getState().release();
    };
    // Nobody can use what they cannot see.
    const onFocus = ({ target }: FocusEvent) => {
      const item = held.find(({ element }) => element.contains(target as Node));
      if (
        item &&
        fallAt(eaten, item.turn, meal) > 0.1 &&
        (target as Element).matches(':focus-visible')
      )
        useStore.getState().release();
    };

    let frame = requestAnimationFrame(function loop(now) {
      frame = requestAnimationFrame(loop);
      const delta = Math.min(0.1, (now - previous) / 1000);
      previous = now;
      const { star, time, playing, intro, exploration, flight, atlasOpen, resisting, swallowed } =
        useStore.getState();
      const grip = intro || exploration || flight ? 0 : gripOf(star);
      if (grip < 0.01) {
        eaten = 0;
        feasting = false;
        if (held.length) letGo();
        if (swallowed !== 'none' || resisting)
          useStore.setState({ swallowed: 'none', resisting: false });
        return;
      }
      if (atlasOpen) return;
      // The text changes as the star does, and its lines move.
      if (!held.length || now - measured > 1500) {
        const before = held;
        held = measure();
        for (const item of before) if (!item.element.isConnected) clear(item);
        measured = now;
      }
      const touched =
        now - active < IDLE * 1000 &&
        document.querySelector(
          '.panel :is(a, button):is(:hover, :focus-visible), .masthead :is(:hover, :focus-within), .timeline :hover',
        ) !== null;
      calm += ((touched ? 1 : 0) - calm) * (1 - Math.exp(-delta * 9));

      // Only the playback feeds the hole. Going back in time gives the page back.
      const ended = time >= life.duration;
      const hungry = !resisting && star && star.ejecta > CLEAR && meal > 0;
      // What controls the playback is there until it ends.
      const goal = hungry ? Math.min(appetiteOf(star.mass), ended ? 1 : 1 - DESSERT) : 0;
      const jumped = Math.abs(time - last) > 0.5;
      last = time;
      feasting = !jumped && (playing || (feasting && ended));
      if (eaten > goal) eaten = Math.max(goal, eaten - delta * 0.9);
      else if (feasting && !touched) {
        // Slowly, but not for ever when somebody skipped to the last seconds.
        const late = Math.max(0, goal - eaten - 0.35);
        eaten = Math.min(goal, eaten + delta * (0.036 + 0.12 * late));
      }
      const full = ended && hungry && eaten >= goal - 0.001;
      const result = full ? (meal > 0.999 ? 'all' : 'part') : 'none';
      if (result !== swallowed) useStore.setState({ swallowed: result });

      const force = grip * (1 - calm);
      const seconds = now / 1000;
      const word = slipAt(seconds, 0.4);
      for (const { element, dx, dy, x, y, near, phase, rank, turn } of held) {
        const slip = slipAt(seconds, phase);
        const fall = fallAt(eaten, turn, meal);
        // The closer to letting go, the more it shakes.
        const shake = Math.sin(seconds * 53 + phase * 40) * slip ** 3 * force;
        // The letters of the name give way in order, the last one first, so that it
        // stretches towards the hole and can still be read.
        const reach = rank
          ? force * ((0.3 + 0.7 * word) * (6 + 64 * rank ** 1.7) + 4 * slip * rank)
          : force * slip * (7 + 20 * near);
        const lean = force * (rank ? word * (4 + 12 * rank) : slip * 2.2) * x;
        const stretch = 1 + force * (rank ? word * 0.24 * rank : slip * 0.035) * Math.abs(x);
        // What falls does not go straight: it starts to circle the hole.
        const swerve = Math.sin(fall * Math.PI) * 0.28;
        const across = x * (reach * (1 - fall) + shake) + dx * fall + dy * swerve;
        const down = y * (reach * (1 - fall) + shake * 0.6) + dy * fall - dx * swerve;
        const size = (1 - fall) ** 0.8;
        element.style.transform = `translate(${across.toFixed(2)}px, ${down.toFixed(2)}px) rotate(${(fall * 80).toFixed(2)}deg) skewX(${(-lean * Math.sign(y || 1)).toFixed(2)}deg) scale(${(stretch * size * (1 + 0.5 * swerve)).toFixed(4)}, ${size.toFixed(4)})`;
        element.style.opacity = fall > 0 ? (1 - smoothstep(0.75, 1, fall)).toFixed(3) : '';
        element.style.pointerEvents = fall > 0.1 ? 'none' : '';
      }
    });
    window.addEventListener('resize', forget);
    window.addEventListener('scroll', forget, { passive: true });
    window.addEventListener('pointermove', stir, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('focusin', onFocus);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', forget);
      window.removeEventListener('scroll', forget);
      window.removeEventListener('pointermove', stir);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('focusin', onFocus);
      letGo();
      useStore.setState({ swallowed: 'none', resisting: false });
    };
  }, [life]);
}
