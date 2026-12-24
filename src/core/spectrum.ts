import { BIRTH, BURN, FLASH_AT, type Life, stateAt, weekAtTime } from './life.ts';
import { blackbody, clamp, smoothstep } from './physics.ts';
import { hash, random } from './random.ts';
import { WEEK } from './types.ts';

/** Colour of the light at a given state. Black holes shine through their disc. */
export function starlight(state: {
  temperature: number;
  remnant: string | null;
}): [number, number, number] {
  return blackbody(state.remnant === 'black-hole' ? 3900 : state.temperature, 1.6);
}

/**
 * The life of a repository as a spectrogram: time runs from left to right, the
 * colour is the temperature of the star, and each week of commits is a line.
 * Returns linear RGB triplets, one for each column.
 */
export function spectrum(life: Life, columns: number): Float32Array {
  const out = new Float32Array(columns * 3);
  const next = random(hash(life.history.repo));
  const collapse = BIRTH + BURN;
  const { activity } = life.tracks;

  for (let x = 0; x < columns; x++) {
    const from = (x / columns) * life.duration;
    const to = ((x + 1) / columns) * life.duration;
    const state = stateAt(life, (from + to) / 2);
    let [r, g, b] = starlight(state);
    // Fine structure, so that quiet stretches still look like light.
    const texture = 0.72 + 0.28 * next();
    let power: number;

    if (from < BIRTH) {
      power = 0.02 + 0.1 * smoothstep(BIRTH * 0.4, BIRTH, from) * texture;
    } else if (from < collapse) {
      const dark = state.phase === 'nebula';
      let peak = 0;
      const first = Math.floor(weekAtTime(life, from));
      const last = Math.max(first, Math.ceil(weekAtTime(life, Math.min(to, collapse))) - 1);
      for (let w = first; w <= last; w++) peak = Math.max(peak, activity[w] ?? 0);
      // Before the first light, commits only show as faint lines.
      power = dark
        ? 0.05 * texture + 0.3 * peak ** 0.75
        : (0.1 + 0.2 * state.vitality) * texture + 0.95 * peak ** 0.75;
      if (life.collapse && to > life.collapse.at) {
        const flash = Math.exp(-Math.max(0, from - life.collapse.at) * 2.2);
        power += 1.2 * flash;
        [r, g, b] = [r + flash, g + flash, b + flash];
      }
    } else {
      const after = from - collapse;
      if (state.phase === 'swelling' || state.phase === 'implosion') {
        power = 0.13 * texture + 0.5 * state.implosion;
      } else if (life.collapse) {
        power = (0.03 + 0.3 * state.accretion) * texture;
      } else if (life.fate === 'white-dwarf') {
        power = (0.1 + 0.6 * Math.exp(-state.ejecta * 0.22)) * texture;
      } else {
        const flash = Math.exp(-Math.max(0, after - FLASH_AT) * 1.5);
        const pulse =
          life.fate === 'neutron-star' ? 0.55 * (Math.sin(after * 14) > 0.86 ? 1 : 0) : 0;
        power = 1.4 * flash + 0.035 * texture + pulse;
        [r, g, b] = [r + flash, g + flash, b + flash];
      }
    }
    out[x * 3] = clamp(r * power);
    out[x * 3 + 1] = clamp(g * power);
    out[x * 3 + 2] = clamp(b * power);
  }
  return out;
}

export interface Tick {
  label: string;
  /** Playback time, in seconds. */
  at: number;
}

/** Calendar years along the playback timeline, thinned out to stay legible. */
export function yearTicks(life: Life, most: number): Tick[] {
  const { startWeek } = life.history;
  const first = new Date(startWeek * 1000).getUTCFullYear() + 1;
  const last = new Date((startWeek + life.endWeek * WEEK) * 1000).getUTCFullYear();
  const step = [1, 2, 5, 10, 20].find((s) => (last - first + 1) / s <= most) ?? 50;
  const ticks: Tick[] = [];
  for (let year = Math.ceil(first / step) * step; year <= last; year += step) {
    const w = (Date.UTC(year, 0, 1) / 1000 - startWeek) / WEEK;
    ticks.push({ label: String(year), at: BIRTH + BURN * (w / life.endWeek) });
  }
  return ticks;
}
