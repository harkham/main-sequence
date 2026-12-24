import { create } from 'zustand';
import { BIRTH, BURN, buildLife, type Life, type StarState, stateAt } from '../core/life.ts';
import { paceAt } from '../core/pace.ts';
import type { AtlasEntry } from '../github/atlas.ts';
import { parseRepo } from '../github/client.ts';
import { demoStar } from '../github/demo.ts';
import { type Exploration, parseOwner } from '../github/explore.ts';
import {
  loadAtlas,
  loadDirectory,
  loadGalaxy,
  loadHistory,
  loadProfile,
} from '../github/source.ts';
import type { ViewOptions } from '../render/view.ts';
import { type Flight, planFlight } from './flight.ts';

export const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export type Mode = 'repo' | Exploration['mode'];

interface Destination {
  compareWith?: string;
  /** Let the two stars fall into each other as soon as they are there. */
  collide?: boolean;
  mode?: Mode;
  path?: string;
  more?: boolean;
  recorded?: boolean;
  stopNow?: boolean;
  push?: boolean;
}

export interface Pending {
  target: string;
  mode: Mode;
  loaded?: number;
  reading?: boolean;
  retryAt?: number | null;
}

export type Tool = 'Compare' | 'Cinema' | 'Planets' | 'Future' | 'Behind the scenes' | 'Story';
export interface Studio {
  tool: Tool;
  companion?: string;
  collide?: boolean;
  login?: string;
  view: ViewOptions;
}
export interface Store {
  studio: Studio | null;
  openStudio(tool: Tool | null, login?: string): void;
  life: Life | null;
  /** Playback time in seconds, updated on every frame. */
  time: number;
  /** The same moment for text, updated a few times a second. */
  star: StarState | null;
  playing: boolean;
  intro: boolean;
  atlasOpen: boolean;
  atlas: AtlasEntry[];
  exploration: Exploration | null;
  pending: Pending | null;
  flight: Flight | null;
  finishFlight(): void;
  error: string | null;
  /** How much of the page a black hole has eaten, once it is done. See pull.ts. */
  swallowed: 'none' | 'part' | 'all';
  /** How many planets it has eaten so far. */
  lostPlanets: number;
  /** The contributor pointed at in the panel. Their planet lights up in the scene. */
  pointed: string | null;
  /** Whether the visitor took the page back. It lasts until the story starts over. */
  resisting: boolean;
  release(): void;
  /** Whether the 3D view works, and if not, why. */
  drawing: 'ok' | 'unsupported' | 'failed';

  start(): Promise<void>;
  observe(input: string, options?: Destination): Promise<boolean>;
  cancel(): void;
  seek(time: number): void;
  toggle(): void;
  advance(delta: number): void;
  stopCommits(): void;
  resumeCommits(): void;
  showIntro(): void;
  setAtlasOpen(open: boolean): void;
  dismissError(): void;
}

let request: AbortController | undefined;
let sinceText = 0;
let started = false;

function writeUrl(query: string, push: boolean) {
  const url = new URL(window.location.href);
  url.search = query;
  if (url.href === window.location.href) return;
  window.history[push ? 'pushState' : 'replaceState'](null, '', url);
}

function currentQuery({ intro, exploration, life }: Store): string {
  if (intro) return '';
  if (exploration) {
    const { mode, target } = exploration;
    const path =
      mode === 'map' && exploration.path ? `&path=${encodeURIComponent(exploration.path)}` : '';
    const recorded = exploration.mode !== 'map' && exploration.recorded;
    return `?${mode}=${target}${path}${recorded ? '&demo' : ''}`;
  }
  return life
    ? `?repo=${life.history.repo}${life.history === demoStar ? '&demo' : ''}${life.hypothetical ? '&stop' : ''}`
    : '';
}

export const useStore = create<Store>()((set, get) => {
  const show = (life: Life, time: number, playing: boolean) =>
    set({ life, time, star: stateAt(life, time), playing });

  return {
    studio: null,
    openStudio(tool, login) {
      set({ studio: tool ? { tool, login, view: {} } : null });
      // Browsers allow it during the click only. Without it, Cinema fills the window.
      if (tool === 'Cinema' && document.fullscreenEnabled)
        document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(
          () => {
            if (get().studio?.tool !== 'Cinema') void document.exitFullscreen();
          },
          () => {},
        );
    },
    life: null,
    time: 0,
    star: null,
    playing: false,
    intro: true,
    atlasOpen: false,
    atlas: [],
    exploration: null,
    flight: null,
    finishFlight() {
      get().flight?.skip();
      set({ flight: null });
    },
    pending: null,
    error: null,
    swallowed: 'none',
    lostPlanets: 0,
    pointed: null,
    resisting: false,
    release: () => set({ swallowed: 'none', resisting: true }),
    drawing: 'ok',

    async start() {
      if (started) return;
      started = true;
      void loadAtlas().then((atlas) => set({ atlas }));
      const open = async () => {
        const params = new URLSearchParams(window.location.search);
        const mode = (['repo', 'map', 'galaxy', 'profile'] as const).find((key) => params.has(key));
        if (mode) {
          await get().observe(params.get(mode) ?? '', {
            mode,
            path: params.get('path') ?? '',
            stopNow: params.has('stop'),
            recorded: params.has('demo'),
            push: false,
          });
        } else home();
      };
      window.addEventListener('popstate', () => void open());
      await open();
    },

    async observe(
      input,
      {
        mode = 'repo',
        compareWith,
        collide = false,
        path = '',
        more = false,
        recorded = false,
        stopNow = false,
        push = true,
      } = {},
    ) {
      const target = mode === 'galaxy' || mode === 'profile' ? parseOwner(input) : parseRepo(input);
      if (
        !target ||
        (mode === 'map' &&
          path.length > 0 &&
          path.split('/').some((part) => !part || part === '.' || part === '..'))
      ) {
        set({
          error: !target
            ? mode === 'galaxy' || mode === 'profile'
              ? 'Write a GitHub username or paste a profile URL.'
              : 'Enter a GitHub username, owner/name or a GitHub URL.'
            : 'This folder path is invalid.',
        });
        if (!push) get().cancel();
        return false;
      }
      request?.abort();
      const controller = new AbortController();
      const { signal } = controller;
      request = controller;
      const flight = prefersReducedMotion() ? null : planFlight(get(), mode, target, signal);
      set({ studio: null, flight, pending: { target, mode }, error: null, atlasOpen: false });
      try {
        if (mode === 'repo') {
          const history =
            recorded && target.toLowerCase() === demoStar.repo
              ? demoStar
              : await loadHistory(target, {
                  signal,
                  onReading: (retryAt) => {
                    if (!signal.aborted) set({ pending: { target, mode, reading: true, retryAt } });
                  },
                });
          if (flight) await flight.covered;
          signal.throwIfAborted();
          const life = buildLife(history, { stopNow });
          const still = prefersReducedMotion();
          show(life, still ? life.duration : life.hypothetical ? BIRTH + BURN - 1 : 0, !still);
          set({
            pending: null,
            intro: false,
            exploration: null,
            studio: compareWith
              ? { tool: 'Compare', companion: compareWith, collide, view: {} }
              : null,
          });
        } else {
          const exploration =
            mode === 'map'
              ? await loadDirectory(target, path, signal)
              : mode === 'profile'
                ? await loadProfile(
                    target,
                    signal,
                    (loaded) => {
                      if (!signal.aborted) set({ pending: { target, mode, loaded } });
                    },
                    recorded,
                  )
                : await loadGalaxy(target, signal, more, recorded);
          if (flight) await flight.covered;
          signal.throwIfAborted();
          set({ pending: null, intro: false, exploration });
        }
        writeUrl(currentQuery(get()), push);
        return true;
      } catch (error) {
        if (signal.aborted) return false;
        set({
          pending: null,
          flight: null,
          error: error instanceof Error ? error.message : 'Something went wrong. Try again.',
        });
        if (!push) get().cancel();
        return false;
      } finally {
        if (request === controller) request = undefined;
      }
    },

    cancel() {
      request?.abort();
      set({ pending: null, flight: null });
      writeUrl(currentQuery(get()), false);
      if (get().intro && !get().life) void openBackground();
    },

    seek(time) {
      const { life } = get();
      if (!life) return;
      const clamped = Math.min(life.duration, Math.max(0, time));
      set({ time: clamped, star: stateAt(life, clamped) });
    },

    toggle() {
      const { life, playing, time } = get();
      if (!life) return;
      if (!playing && time >= life.duration) get().seek(0);
      set({ playing: !playing });
    },

    advance(delta) {
      const { life, playing, time, intro } = get();
      if (!life || !playing) return;
      // Behind the introduction, time stands still: only the plasma moves.
      if (intro) return;
      const slow = get().studio?.tool === 'Cinema' && stateAt(life, time).phase === 'supernova';
      const next = Math.min(life.duration, time + delta * paceAt(life, time) * (slow ? 0.46 : 1));
      const ended = next >= life.duration;
      sinceText += delta;
      if (sinceText > 0.1 || ended) {
        sinceText = 0;
        set({ time: next, star: stateAt(life, next), playing: !ended });
      } else {
        set({ time: next });
      }
    },

    stopCommits() {
      const { life } = get();
      if (!life || life.dead) return;
      const next = buildLife(life.history, { stopNow: true });
      const still = prefersReducedMotion();
      show(next, still ? next.duration : BIRTH + BURN - 0.01, !still);
      writeUrl(currentQuery(get()), true);
    },

    resumeCommits() {
      const { life } = get();
      if (!life) return;
      const next = buildLife(life.history);
      show(next, next.duration, false);
      writeUrl(currentQuery(get()), true);
    },

    showIntro() {
      home();
      writeUrl('', true);
    },
    setAtlasOpen: (atlasOpen) => set({ atlasOpen }),
    dismissError: () => set({ error: null }),
  };

  function home() {
    request?.abort();
    set({
      studio: null,
      intro: true,
      atlasOpen: false,
      exploration: null,
      pending: null,
      flight: null,
      error: null,
    });
    if (!get().life) void openBackground();
  }

  async function openBackground() {
    try {
      const repo = (await loadAtlas())[0]?.repo;
      if (!repo || get().life || !get().intro) return;
      const history = await loadHistory(repo, {
        signal: new AbortController().signal,
      });
      if (get().life || !get().intro) return;
      const life = buildLife(history);
      show(life, BIRTH + BURN * 0.72, true);
    } catch {
      // The introduction also works in front of an empty sky.
    }
  }
});
