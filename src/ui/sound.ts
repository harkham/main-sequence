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
  /** Off, until someone asks for it. A page that makes noise by itself is rude. */
  on: boolean;
  /** From 0 to 1. The sound card and the videos of the studio have their own. */
  volume: number;
  toggle(): void;
  setVolume(volume: number): void;
  /** After a reload it can be on without a sound yet: any click will do. */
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
    // Without storage, the visitor asks again next time.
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
  on: canPlay && remembered(KEY) === 'on',
  volume: volumeOf(remembered(VOLUME)),
  toggle() {
    const { volume, setVolume } = get();
    // Without a sound yet, or without volume, the click asks for it.
    const on = !get().on || !orchestra || volume === 0;
    if (on && volume === 0) setVolume(1);
    set({ on });
    remember(KEY, on ? 'on' : null);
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
    if (get().on && !orchestra) start().catch(() => set({ on: false }));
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
