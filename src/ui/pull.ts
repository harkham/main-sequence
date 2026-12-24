import { useEffect } from 'react';
import { CLEAR, hasEpilogue, type Life, type StarState, stateAt } from '../core/life.ts';
import { clamp, lerp, smoothstep } from '../core/physics.ts';
import { starCentre } from '../render/direction.ts';
import { type Feast, fallAt, planetTurn } from '../render/plunge.ts';
import { pixelRatio, type Shape, Spaghetti, type Strand, type View } from '../render/spaghetti.ts';
import { MARGIN, rasterize } from './raster.ts';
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

/**
 * What the page and the engine tell each other: how much the hole has eaten, how
 * brightly that lights its disc, and how the engine shows the hole: the radius of
 * its shadow in pixels, and the sine of the height of the eye above its disc.
 */
export const tide: Feast & { glow: number; shadow: number; tilt: number } = {
  eaten: 0,
  meal: 0,
  glow: 0,
  shadow: 0,
  tilt: 0.2,
};

/** Where something is when nothing pulls on it, in pixels from the hole. */
interface Place {
  box: Strand['box'];
  /** The point that stays in place when it is bent. */
  pivot: { x: number; y: number };
  /** The direction of the hole, and how far it is. */
  x: number;
  y: number;
  distance: number;
}

interface Held extends Place {
  element: HTMLElement;
  /** 0 to 1: how close it is. */
  near: number;
  phase: number;
  /** For a letter of the name, its place in the word, up to 1. Otherwise 0. */
  rank: number;
  turn: number;
  /** How it holds on, and how it did when it let go. */
  shape: Shape;
  grasp: Shape | null;
  /** Its picture, while it falls. */
  strand: Strand | null;
}

const STILL: Shape = [1, 0, 0, 1, 0, 0];

const blend = (a: Shape, b: Shape, t: number): Shape => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
  lerp(a[3], b[3], t),
  lerp(a[4], b[4], t),
  lerp(a[5], b[5], t),
];

/** The text goes first, then the navigation, and what controls the playback goes last. */
const COURSES = [
  '.owner > *, .name > span, .caption > *, .readings > div, .date, .fate > *',
  '.masthead > :not(nav), .masthead nav > button',
  '.hole-size, .timeline > *',
];
const SERVED = [0, 0.6, 0.88, 1];

/** Null for what takes no room, like what a small screen leaves out. */
function placeOf(element: Element, rank: number, stage: DOMRect): Place | null {
  const rect = element.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const hole = starCentre(stage.width, stage.height);
  const left = rect.left - stage.left - hole.x;
  const top = rect.top - stage.top - hole.y;
  const x = left + rect.width / 2;
  const y = top + rect.height / 2;
  const distance = Math.hypot(x, y) || 1;
  return {
    box: [left - MARGIN, top - MARGIN, rect.width + 2 * MARGIN, rect.height + 2 * MARGIN],
    // Letters lean from the foot of their left side, as their CSS says.
    pivot: rank ? { x: left, y: top + rect.height * 0.6 } : { x, y },
    x: -x / distance,
    y: -y / distance,
    distance,
  };
}

/** Where everything is when nothing pulls on it. What was falling keeps its turn. */
function measure(before: Held[], stage: DOMRect): Held[] {
  const known = new Map(before.map((item) => [item.element, item]));
  const reach = Math.hypot(stage.width, stage.height);
  const courses = COURSES.map((selector) => [...document.querySelectorAll<HTMLElement>(selector)]);
  // All the writes, then all the reads: the browser works out the page only once.
  for (const element of courses.flat()) element.style.transform = '';
  const all: Held[] = [];
  for (const [course, elements] of courses.entries()) {
    const held = elements.flatMap((element, index): Held[] => {
      const siblings = element.parentElement;
      const position = siblings ? [...siblings.children].indexOf(element) : 0;
      const rank = siblings?.className === 'name' ? (position + 1) / siblings.children.length : 0;
      const place = placeOf(element, rank, stage);
      if (!place) return [];
      const near = clamp(1.25 - (1.5 * place.distance) / reach);
      const phase = phaseOf(index);
      return [
        { element, ...place, near, phase, rank, turn: 0, shape: STILL, grasp: null, strand: null },
      ];
    });
    // The closest things fall first.
    const [from = 0, to = 1] = SERVED.slice(course);
    const queue = held.toSorted((a, b) => b.near - a.near || b.rank - a.rank);
    for (const [index, item] of queue.entries()) {
      item.turn = lerp(from, to, index / Math.max(1, queue.length - 1));
    }
    for (const item of held) {
      const old = known.get(item.element);
      // A picture in flight shows the element as it was when it let go.
      if (old?.strand) all.push(old);
      else all.push(old?.grasp ? { ...item, turn: old.turn, grasp: old.grasp } : item);
    }
  }
  return all;
}

/** How the engine shows the hole, for the pictures that fall into it. */
function viewOf({ clientWidth: width, clientHeight: height }: Element): View {
  const hole = starCentre(width, height);
  return { width, height, hole, shadow: tide.shadow || 90, tilt: tide.tilt };
}

const clear = ({ element }: Held) => {
  element.style.transform = '';
  element.style.opacity = '';
  element.style.pointerEvents = '';
};

/** Seconds without a movement after which nobody seems to need the page. */
const IDLE = 5;
/** How many times the pictures are made again when the graphics card takes them back. */
const SECOND_CHANCES = 2;

/**
 * Past a certain size, a black hole pulls on the text of the page, which holds on
 * as best it can. During the playback the hole wins, little by little: what lets go is
 * drawn out into a thread and swallowed. The bigger the hole, the more it takes, and
 * next to the biggest ones nothing is left. The page comes back with a button, the
 * Escape key, or the focus of the keyboard.
 *
 * Everything calms down under the pointer, so that a button never runs away, and
 * nothing moves for people who asked for less motion.
 */
export function usePull(life: Life | null) {
  useEffect(() => {
    if (!life || prefersReducedMotion()) return;
    const meal = mealOf(life);
    const { contributors } = life.history;
    let held: Held[] = [];
    let stage: Element | null = null;
    let measured = 0;
    let calm = 0;
    let eaten = 0;
    let feasting = false;
    let last = 0;
    let active = 0;
    let previous = performance.now();
    // Without WebGL, or in a browser that cannot paint the page, things fade instead.
    let spaghetti: Spaghetti | null = null;
    let able = true;
    let chances = SECOND_CHANCES;

    const giveUp = () => {
      for (const item of held) item.strand = null;
      spaghetti?.dispose();
      spaghetti = null;
    };
    const onLost = () => {
      giveUp();
      able = chances-- > 0;
    };
    const threads = () => {
      if (spaghetti || !able) return spaghetti;
      spaghetti = Spaghetti.create(onLost);
      able = spaghetti !== null;
      if (spaghetti) {
        spaghetti.canvas.className = 'spaghetti';
        spaghetti.canvas.hidden = true;
        spaghetti.canvas.setAttribute('aria-hidden', 'true');
        document.querySelector('.app')?.append(spaghetti.canvas);
        const page = document.querySelector('.stage');
        if (page) spaghetti.warm(viewOf(page));
      }
      return spaghetti;
    };
    // Made while the star is born, so that the first thing to fall does not wait for it.
    const early = meal > 0 ? window.setTimeout(threads, 600) : undefined;

    const drop = (item: Held) => {
      if (item.strand) spaghetti?.remove(item.strand);
      item.strand = null;
      item.grasp = null;
    };
    const letGo = () => {
      for (const item of held) {
        drop(item);
        clear(item);
      }
      held = [];
      if (spaghetti) spaghetti.canvas.hidden = true;
    };
    const rest = () => {
      eaten = 0;
      feasting = false;
      tide.eaten = 0;
      tide.meal = 0;
      tide.glow = 0;
      if (useStore.getState().lostPlanets) useStore.setState({ lostPlanets: 0 });
    };
    /** Hides an element, and puts its picture in the hands of the hole. */
    const take = (item: Held) => {
      item.grasp ??= item.shape;
      item.element.style.transform = '';
      const painter = threads();
      if (!painter || !stage) return;
      try {
        // Its text may have changed since the last measure, and the lines around it.
        Object.assign(item, placeOf(item.element, item.rank, stage.getBoundingClientRect()));
        item.strand = painter.add(rasterize(item.element, pixelRatio()), item.box);
      } catch (error) {
        console.warn(error);
        giveUp();
        able = false;
      }
    };
    const forget = () => {
      measured = 0;
    };
    // The pictures no longer have the right size, nor the right place.
    const resize = () => {
      letGo();
      forget();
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
      const {
        star,
        time,
        playing,
        intro,
        exploration,
        flight,
        atlasOpen,
        resisting,
        swallowed,
        lostPlanets,
      } = useStore.getState();
      const grip = intro || exploration || flight ? 0 : gripOf(star);
      if (grip < 0.01) {
        rest();
        if (held.length) letGo();
        if (swallowed !== 'none' || resisting)
          useStore.setState({ swallowed: 'none', resisting: false });
        return;
      }
      if (atlasOpen) return;
      // The text changes as the star does, and its lines move.
      if (!held.length || now - measured > 1500) {
        stage = document.querySelector('.stage');
        const before = held;
        held = stage ? measure(before, stage.getBoundingClientRect()) : [];
        const kept = new Set(held);
        for (const item of before) {
          if (kept.has(item)) continue;
          drop(item);
          if (!item.element.isConnected) clear(item);
        }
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
      // The panel counts the planets that are left.
      const lost = contributors.filter(
        ({ firstWeek }, index) =>
          star &&
          firstWeek <= star.week &&
          fallAt(eaten, planetTurn(index, contributors.length), meal) === 1,
      ).length;
      if (lost !== lostPlanets) useStore.setState({ lostPlanets: lost });

      const force = grip * (1 - calm);
      const seconds = now / 1000;
      const word = slipAt(seconds, 0.4);
      const falling: { strand: Strand; pivot: Place['pivot']; fall: number; shape: Shape }[] = [];
      let glow = 0;
      for (const item of held) {
        const { element, x, y, near, phase, rank, turn } = item;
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
        const skew = Math.tan((-lean * Math.sign(y || 1) * Math.PI) / 180);
        item.shape = [stretch, 0, skew, 1, x * (reach + shake), y * (reach + shake * 0.6)];

        if (fall === 0) {
          if (item.grasp) drop(item);
          element.style.transform = `matrix(${item.shape.map((n, i) => n.toFixed(i < 4 ? 4 : 2)).join()})`;
          element.style.opacity = '';
          element.style.pointerEvents = '';
          continue;
        }
        element.style.pointerEvents = 'none';
        if (fall === 1) {
          // Its text may have changed when it comes back: that needs a new picture.
          drop(item);
          item.grasp = item.shape;
          element.style.opacity = '0';
          continue;
        }
        if (!item.strand) take(item);
        const { strand, grasp } = item;
        if (!strand || !grasp) {
          element.style.opacity = (1 - fall).toFixed(3);
          continue;
        }
        element.style.opacity = '0';
        // From the moment it lets go, it no longer struggles.
        const shape = blend(item.shape, grasp, smoothstep(0, 0.12, fall));
        falling.push({ strand, pivot: item.pivot, fall, shape });
        glow += Math.sin(Math.PI * clamp((fall - 0.35) / 0.65));
      }
      const painter = spaghetti;
      if (painter && stage && falling.length) {
        painter.begin(viewOf(stage));
        for (const { strand, pivot, fall, shape } of falling)
          painter.draw(strand, fall, shape, pivot);
      }
      if (painter) painter.canvas.hidden = falling.length === 0;
      tide.eaten = eaten;
      tide.meal = meal;
      tide.glow += (Math.min(1, glow) - tide.glow) * (1 - Math.exp(-delta * 4));
    });
    window.addEventListener('resize', resize);
    window.addEventListener('scroll', forget, { passive: true });
    window.addEventListener('pointermove', stir, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('focusin', onFocus);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(early);
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', forget);
      window.removeEventListener('pointermove', stir);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('focusin', onFocus);
      letGo();
      rest();
      spaghetti?.dispose();
      useStore.setState({ swallowed: 'none', resisting: false });
    };
  }, [life]);
}
