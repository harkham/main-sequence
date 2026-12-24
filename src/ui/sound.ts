import { create } from 'zustand';
import type { Scene } from '../audio/conductor.ts';
import type { Orchestra } from '../audio/orchestra.ts';
import { clamp } from '../core/physics.ts';
import { driftMix } from '../core/score.ts';
import { useStore } from './store.ts';

const KEY = 'main-sequence:sound';
const VOLUME = 'main-sequence:volume';
/** Milliseconds after which a view that says nothing is gone. */
const GONE = 250;

interface SoundStore {
  /** On, unless the visitor turned it off. Nothing is heard before their first click or key. */
  on: boolean;
  /** From 0 to 1. The sound card and the videos of the studio have their own. */
  volume: number;
  toggle(): void;
  setVolume(volume: number): void;
  /** It can be on without a sound yet, since browsers wait for a click. */
  wake(): void;
}

let ctx: AudioContext | null = null;
let orchestra: Orchestra | null = null;
let heard: { scene: Scene; at: number } | null = null;
let frame = 0;
let takeoff: { flight: unknown; at: number } | null = null;

export const canPlay = typeof AudioContext === 'function' && typeof Worker === 'function';

function remember(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Without storage, the next visit starts with the sound on.
  }
}

function remembered(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** What was stored may be anything. */
export function volumeOf(stored: string | null) {
  const volume = stored ? Number(stored) : 1;
  return Number.isFinite(volume) ? clamp(volume) : 1;
}

/** A view tells what it shows, on each frame. Nothing is computed when the sound is off. */
export function hear(describe: () => Scene | null) {
  if (!orchestra || !useSound.getState().on) return;
  const scene = describe();
  if (scene) heard = { scene, at: performance.now() };
}

/** For a recording, when there is something to record. */
export function soundTrack() {
  const { on, volume } = useSound.getState();
  return on && volume > 0 ? (orchestra?.track ?? null) : null;
}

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
    orchestra.volume = useSound.getState().volume;
  }
  // Loading takes a moment: the first click may have led to another tab, or to silence.
  if (!useSound.getState().on || document.hidden) return stop();
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(tick);
  await orchestra.wake();
}

function stop() {
  cancelAnimationFrame(frame);
  orchestra?.rest();
}

export const useSound = create<SoundStore>()((set, get) => ({
  on: canPlay && remembered(KEY) !== 'off',
  volume: volumeOf(remembered(VOLUME)),
  toggle() {
    const { volume, setVolume } = get();
    // Without volume, the click asks for the sound.
    const on = !get().on || volume === 0;
    if (on && volume === 0) setVolume(1);
    set({ on });
    remember(KEY, on ? null : 'off');
    if (on) start().catch(() => set({ on: false }));
    else stop();
  },
  setVolume(volume) {
    set({ volume });
    remember(VOLUME, volume === 1 ? null : `${volume}`);
    if (orchestra) orchestra.volume = volume;
    else get().wake();
  },
  wake() {
    if (get().on && ctx?.state !== 'running') start().catch(() => set({ on: false }));
  },
}));

if (canPlay) {
  // The first click or key starts it. Some keys, like Escape, do not count for the
  // browser: then the next one will do. The speaker and its key decide for themselves.
  const begin = (event: Event) => {
    if (!useSound.getState().on || ctx?.state === 'running') return;
    if (event instanceof KeyboardEvent && event.key.toLowerCase() === 'm') return;
    if (event.target instanceof Element && event.target.closest('.sound button')) return;
    start().catch(() => {});
  };
  for (const event of ['pointerup', 'keydown']) window.addEventListener(event, begin);
  document.addEventListener('visibilitychange', () => {
    if (!useSound.getState().on || !orchestra) return;
    if (document.hidden) stop();
    else void start();
  });
}
