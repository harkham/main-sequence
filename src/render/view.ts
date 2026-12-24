import type { Life, StarState } from '../core/life.ts';
import type { Orbit } from '../core/score.ts';
import type { Contributor } from '../core/types.ts';
export type SpecialView =
  | { kind: 'planet'; person: Contributor; age: number }
  | {
      kind: 'binary';
      place: (index: number, x: number, y: number) => void;
      states: readonly [StarState, StarState];
      seconds: number;
      collision: number | null;
      other: string;
      stars: number;
      /** Whether they are falling, and not stopped on a frame. */
      falling: boolean;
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
