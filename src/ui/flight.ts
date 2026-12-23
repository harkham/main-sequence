import { smoothstep } from '../core/physics.ts';
import type { Mode, Store } from './store.ts';

/** The renderer and the router meet once the old view is fully obscured. */
export class Flight {
  readonly repo: string;
  readonly mode: 'repo' | 'map';
  readonly returning: boolean;
  readonly duration: number;
  private cover!: () => void;
  readonly covered = new Promise<void>((resolve) => {
    this.cover = resolve;
  });
  private progress = 0;
  private waiting = 0;
  rendered = false;

  constructor(repo: string, mode: 'repo' | 'map', returning: boolean, signal: AbortSignal) {
    this.repo = repo;
    this.mode = mode;
    this.returning = returning;
    this.duration = returning ? 1.85 : 2.65;
    signal.addEventListener('abort', this.cover, { once: true });
  }

  get approach() {
    return this.returning ? 1 : smoothstep(0.65, 1, this.progress);
  }

  skip() {
    this.cover();
  }

  advance(seconds: number, pending: boolean, needsFrame: boolean) {
    // Coast in open space while GitHub is busy. Give a cold WebGL engine
    // time to draw its first frame, but never trap the visitor on a GPU error.
    if (!pending && needsFrame && !this.rendered) this.waiting += seconds;
    const limit = pending ? 0.53 : needsFrame && !this.rendered && this.waiting < 4 ? 0.69 : 1;
    this.progress = Math.min(limit, this.progress + seconds / this.duration);
    if (this.progress >= 0.23) this.cover();
    return this.progress;
  }
}

export function planFlight(state: Store, mode: Mode, target: string, signal: AbortSignal) {
  const view = state.exploration;
  if (state.intro || state.atlasOpen || mode === 'profile') return null;
  if (
    (view?.mode === 'galaxy' || view?.mode === 'profile') &&
    mode !== 'galaxy' &&
    view.items.some((p) => p.repo.toLowerCase() === target.toLowerCase())
  ) {
    return new Flight(target, mode, false, signal);
  }
  if (mode === 'galaxy' && view?.mode !== 'galaxy' && view?.mode !== 'profile') {
    const repo = view?.target ?? state.life?.history.repo;
    if (repo && repo.split('/')[0]?.toLowerCase() === target.toLowerCase())
      return new Flight(repo, view ? 'map' : 'repo', true, signal);
  }
  return null;
}
