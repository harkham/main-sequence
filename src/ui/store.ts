import { create } from 'zustand';
import { BIRTH, BURN, buildLife, type Life, type StarState, stateAt } from '../core/life.ts';
import type { AtlasEntry } from '../github/atlas.ts';
import { ObservationError, parseRepo } from '../github/client.ts';
import { loadAtlas, loadHistory } from '../github/source.ts';

export const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface Store {
  life: Life | null;
  /** Playback time in seconds, updated on every frame. */
  time: number;
  /** The same moment for text, updated a few times a second. */
  star: StarState | null;
  playing: boolean;
  intro: boolean;
  atlasOpen: boolean;
  atlas: AtlasEntry[];
  /** The repository being fetched, if any. */
  pending: { repo: string; preparing: boolean } | null;
  error: string | null;
  /** Whether the 3D view works, and if not, why. */
  drawing: 'ok' | 'unsupported' | 'failed';

  start(): Promise<void>;
  observe(input: string, options?: { stopNow?: boolean; push?: boolean }): Promise<void>;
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

function writeUrl(repo: string | null, stopNow: boolean, push: boolean) {
  const url = new URL(window.location.href);
  url.search = repo ? `?repo=${repo}${stopNow ? '&stop' : ''}` : '';
  if (url.href === window.location.href) return;
  window.history[push ? 'pushState' : 'replaceState'](null, '', url);
}

export const useStore = create<Store>()((set, get) => {
  const show = (life: Life, time: number, playing: boolean) =>
    set({ life, time, star: stateAt(life, time), playing });

  return {
    life: null,
    time: 0,
    star: null,
    playing: false,
    intro: true,
    atlasOpen: false,
    atlas: [],
    pending: null,
    error: null,
    drawing: 'ok',

    async start() {
      if (started) return;
      started = true;
      const atlas = await loadAtlas();
      set({ atlas });
      const open = async () => {
        const params = new URLSearchParams(window.location.search);
        const repo = params.get('repo');
        if (repo)
          await get().observe(repo, {
            stopNow: params.has('stop'),
            push: false,
          });
        else set({ intro: true, error: null });
        // Something must shine behind the introduction, or behind an error.
        if (!get().life && atlas[0]) await openBackground(atlas[0].repo);
      };
      window.addEventListener('popstate', () => void open());
      await open();
    },

    async observe(input, { stopNow = false, push = true } = {}) {
      const repo = parseRepo(input);
      if (!repo) {
        set({
          error: 'Write a repository as owner/name, or paste its GitHub address.',
        });
        return;
      }
      request?.abort();
      const controller = new AbortController();
      request = controller;
      set({ pending: { repo, preparing: false }, error: null });
      try {
        const history = await loadHistory(repo, {
          signal: controller.signal,
          onPreparing: () => {
            if (request === controller) set({ pending: { repo, preparing: true } });
          },
        });
        if (controller.signal.aborted) return;
        const life = buildLife(history, { stopNow });
        const still = prefersReducedMotion();
        set({ pending: null, intro: false, atlasOpen: false });
        show(life, still ? life.duration : life.hypothetical ? BIRTH + BURN - 1 : 0, !still);
        writeUrl(history.repo, life.hypothetical, push);
      } catch (error) {
        if (controller.signal.aborted) return;
        set({
          pending: null,
          error:
            error instanceof ObservationError || error instanceof Error
              ? error.message
              : 'Something went wrong. Try again.',
        });
      }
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
      const next = Math.min(life.duration, time + delta);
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
      writeUrl(life.history.repo, true, true);
    },

    resumeCommits() {
      const { life } = get();
      if (!life) return;
      const next = buildLife(life.history);
      show(next, next.duration, false);
      writeUrl(life.history.repo, false, true);
    },

    showIntro() {
      set({ intro: true, atlasOpen: false, error: null });
      writeUrl(null, false, true);
    },
    setAtlasOpen: (atlasOpen) => set({ atlasOpen }),
    dismissError: () => set({ error: null }),
  };

  async function openBackground(repo: string) {
    try {
      const history = await loadHistory(repo, {
        signal: new AbortController().signal,
        onPreparing: () => {},
      });
      if (get().life) return;
      const life = buildLife(history);
      show(life, BIRTH + BURN * 0.72, true);
    } catch {
      // The introduction also works in front of an empty sky.
    }
  }
});
