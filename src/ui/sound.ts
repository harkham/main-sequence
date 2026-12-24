import { create } from 'zustand';
import type { Scene } from '../audio/conductor.ts';
import type { Orchestra } from '../audio/orchestra.ts';
import { clamp } from '../core/physics.ts';
import { driftMix } from '../core/score.ts';
import { useStore } from './store.ts';

const KEY = 'main-sequence:sound';
/** Milliseconds after which a view that says nothing is gone. */
const GONE = 250;

interface SoundStore {
  /** Off, until someone asks for it. A page that makes noise by itself is rude. */
  on: boolean;
  toggle(): void;
}

let ctx: AudioContext | null = null;
let orchestra: Orchestra | null = null;
let heard: { scene: Scene; at: number } | null = null;
let frame = 0;
let takeoff: { flight: unknown; at: number } | null = null;

export const canPlay = typeof AudioContext === 'function' && typeof Worker === 'function';

function remember(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, 'on');
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage, the visitor asks again next time.
  }
}

function remembered() {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

/** A view tells what it shows, on each frame. Nothing is computed when the sound is off. */
export function hear(describe: () => Scene | null) {
  if (!orchestra || !useSound.getState().on) return;
  const scene = describe();
  if (scene) heard = { scene, at: performance.now() };
}

/** For a recording, when there is something to record. */
export const soundTrack = () => (useSound.getState().on ? (orchestra?.track ?? null) : null);

/** Between two stars, and in front of the maps, there is only space. */
function drift(now: number): Scene {
  const { flight } = useStore.getState();
  if (!flight) takeoff = null;
  else if (takeoff?.flight !== flight) takeoff = { flight, at: now };
  const age = takeoff ? (now - takeoff.at) / 1000 : 0;
  const speed = !flight
    ? 0
    : flight.returning
      ? Math.sin(Math.PI * clamp(age / flight.duration))
      : clamp(age / 0.7) * (1 - flight.approach);
  return { name: 'space', time: 0, playing: false, mix: driftMix(speed), cues: [] };
}

function tick(now: number) {
  frame = requestAnimationFrame(tick);
  const recent = heard && now - heard.at < GONE && !useStore.getState().flight;
  orchestra?.hear(recent && heard ? heard.scene : drift(now));
}

async function start() {
  // Browsers only let a page be heard after a click, and Safari wants it in the click.
  ctx ??= new AudioContext({ latencyHint: 'balanced' });
  void ctx.resume();
  if (!orchestra) {
    const { Orchestra } = await import('../audio/orchestra.ts');
    orchestra ??= new Orchestra(ctx);
  }
  if (!useSound.getState().on) return;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(tick);
  await orchestra.wake();
}

function stop() {
  cancelAnimationFrame(frame);
  orchestra?.rest();
}

export const useSound = create<SoundStore>()((set, get) => ({
  on: canPlay && remembered(),
  toggle() {
    // After a reload it can be on without a sound yet: then the click is what it waits for.
    const on = !get().on || !orchestra;
    set({ on });
    remember(on);
    if (on) start().catch(() => set({ on: false }));
    else stop();
  },
}));

if (canPlay) {
  // Someone who chose the sound last time gets it back with the first click.
  if (useSound.getState().on) {
    const events = ['pointerup', 'keydown'] as const;
    const begin = ({ target }: Event) => {
      if (target instanceof Element && target.closest('.sound')) return;
      for (const event of events) window.removeEventListener(event, begin);
      if (useSound.getState().on && !orchestra) start().catch(() => {});
    };
    for (const event of events) window.addEventListener(event, begin);
  }
  document.addEventListener('visibilitychange', () => {
    if (!useSound.getState().on || !orchestra) return;
    if (document.hidden) stop();
    else void start();
  });
}
