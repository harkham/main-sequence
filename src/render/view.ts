import type { Duel, DuelFrame } from '../core/duel.ts';
import type { Life, StarState } from '../core/life.ts';
import type { Orbit } from '../core/score.ts';
import type { Contributor } from '../core/types.ts';
export type SpecialView =
  | {
      kind: 'planets';
      people: readonly Contributor[];
      /** Which one is in the middle. Between two of them, a fraction. */
      position: number;
      /** Seconds since the view opened. */
      age: number;
    }
  | {
      kind: 'binary';
      place: (index: number, x: number, y: number, opacity: number) => void;
      states: readonly [StarState, StarState];
      seconds: number;
      collision: number | null;
      repos: readonly [string, string];
      /** Their GitHub stars. */
      stars: readonly [number, number];
      /** Whether they are falling, and not stopped on a frame. */
      falling: boolean;
      /** A story before the collision, which then follows the frame and not the clock. */
      duel?: { plan: Duel; frame: DuelFrame };
      /** Where the picture shows them. The renderer writes it, for the sound. */
      orbit?: Orbit;
    };
export interface Layers {
  wireframe: boolean;
  gas: boolean;
  bloom: boolean;
  streams: boolean;
  planets: boolean;
  gazers: boolean;
  sky: boolean;
}
export const defaults: Layers = {
  wireframe: false,
  gas: true,
  bloom: true,
  streams: true,
  planets: true,
  gazers: true,
  sky: true,
};
export interface ViewOptions {
  layers?: Layers;
  special?: SpecialView;
  cinema?: boolean;
  future?: { life: Life; time: number };
  capture?: (canvas: HTMLCanvasElement, state: StarState) => void;
  stats?: (calls: number, points: number) => void;
}
