import { beforeAll, describe, expect, it } from 'vitest';
import { decibels, limit, peak, pitch, rms, type Sound, silence } from '../src/audio/dsp.ts';
import { instruments, TURNS } from '../src/audio/instruments.ts';
import { CHIRP, RISER, TURN } from '../src/core/score.ts';
import { volumeOf } from '../src/ui/sound.ts';

// Half the rate of the real thing: the same equations, twice as fast.
const RATE = 24_000;
const bank = new Map<string, Sound>();
beforeAll(() => {
  for (const [name, make] of Object.entries(instruments)) bank.set(name, make(RATE));
}, 60_000);

const get = (name: string) => {
  const sound = bank.get(name);
  if (!sound) throw new Error(`No ${name}`);
  return sound;
};
const loops = () => [...bank].filter(([name]) => /^(deep|wind|fire|disc|pulse)/.test(name));
const hits = () => [...bank].filter(([name]) => !loops().some(([loop]) => loop === name));

/** The energy of one frequency. */
function energy({ left, rate }: Sound, frequency: number, from = 0, to = left.length) {
  let re = 0;
  let im = 0;
  for (let i = from; i < to; i++) {
    const phase = (2 * Math.PI * frequency * i) / rate;
    re += (left[i] ?? 0) * Math.cos(phase);
    im += (left[i] ?? 0) * Math.sin(phase);
  }
  return (re * re + im * im) / (to - from) ** 2;
}

/** The loudest of a few milliseconds. */
function loudest({ left, right, rate }: Sound, from: number, to: number) {
  let most = 0;
  for (let i = Math.max(0, Math.round(from * rate)); i < Math.min(left.length, to * rate); i++)
    most = Math.max(most, Math.abs(left[i] ?? 0), Math.abs(right[i] ?? 0));
  return most;
}

describe('the instruments', () => {
  it('never go over what a speaker can play, nor push its membrane to one side', () => {
    for (const [name, sound] of bank) {
      expect(Number.isFinite(rms(sound)), name).toBe(true);
      expect(peak(sound), name).toBeLessThanOrEqual(1);
      expect(rms(sound), name).toBeGreaterThan(0);
      const mean = sound.left.reduce((sum, x) => sum + x, 0) / sound.left.length;
      expect(Math.abs(mean), name).toBeLessThan(0.02);
    }
  });

  it('repeat without a seam', () => {
    for (const [name, { left, right }] of loops()) {
      for (const channel of [left, right]) {
        let step = 0;
        for (let i = 1; i < channel.length; i++)
          step = Math.max(step, Math.abs((channel[i] ?? 0) - (channel[i - 1] ?? 0)));
        const seam = Math.abs((channel[0] ?? 0) - (channel.at(-1) ?? 0));
        expect(seam, name).toBeLessThanOrEqual(step);
      }
    }
  });

  it('start and stop without a click', () => {
    for (const [name, { left, right }] of hits()) {
      for (const channel of [left, right]) {
        expect(Math.abs(channel[0] ?? 1), name).toBeLessThan(0.02);
        expect(Math.abs(channel.at(-1) ?? 1), name).toBeLessThan(0.002);
      }
    }
  });

  it('keep low notes in the middle and open the high ones', () => {
    const correlation = ({ left, right }: Sound) => {
      let both = 0;
      let l = 0;
      let r = 0;
      for (let i = 0; i < left.length; i++) {
        both += (left[i] ?? 0) * (right[i] ?? 0);
        l += (left[i] ?? 0) ** 2;
        r += (right[i] ?? 0) ** 2;
      }
      return both / Math.sqrt(l * r);
    };
    expect(correlation(get('deep'))).toBeGreaterThan(0.9);
    expect(correlation(get('pulse'))).toBeGreaterThan(0.7);
    expect(correlation(get('wind'))).toBeLessThan(0.4);
  });

  it('hold their breath before the blast, and hit at once', () => {
    const riser = get('riser');
    expect(loudest(riser, RISER - 0.5, RISER - 0.2)).toBeGreaterThan(0.3);
    expect(loudest(riser, RISER - 0.1, RISER)).toBeLessThan(0.001);
    const boom = get('boom');
    expect(loudest(boom, 0, 0.015)).toBeGreaterThan(0.6);
    // It rolls on for seconds, and small speakers hear it too.
    expect(decibels(loudest(boom, 3, 3.5))).toBeGreaterThan(-24);
    expect(energy(boom, 116, 0, RATE)).toBeGreaterThan(1e-7);
  });

  it('burst, land and roll, but never ring like a bell', () => {
    // A bell is a few high notes that last. Half a second after the start, no single
    // note may stand out above the middle of a piano.
    for (const name of ['ignite', 'land', 'pass', 'wave', 'nova', 'boom', 'fire']) {
      const sound = get(name);
      const energies: number[] = [];
      for (let note = 60; note < 108; note += 0.5)
        energies.push(energy(sound, pitch(note), 0.5 * RATE, 1.3 * RATE));
      energies.sort((a, b) => a - b);
      const middle = energies[Math.floor(energies.length / 2)] ?? 0;
      expect(energies.at(-1), name).toBeLessThan(1e-9 + 300 * middle);
    }
  });

  it.each([RATE, 44_100, 48_000])(
    'centres each short radio pulse on its sweep at %i Hz',
    (rate) => {
      const sound = rate === RATE ? get('pulse') : instruments.pulse?.(rate);
      if (!sound) throw new Error('No pulse');
      const { left, right } = sound;
      expect(left.length / rate).toBeCloseTo(TURNS * TURN, 4);
      // Include the first sweep, whose leading edge wraps around the loop.
      const power = (t: number) => {
        let sum = 0;
        for (let i = Math.round((t - 0.004) * rate); i < (t + 0.004) * rate; i++) {
          const k = (left.length + i) % left.length;
          sum += (left[k] ?? 0) ** 2 + (right[k] ?? 0) ** 2;
        }
        return sum;
      };
      const cores = [];
      for (let beat = 0; beat < TURNS; beat++) {
        const t = beat * TURN;
        const core = power(t);
        cores.push(core);
        for (const offset of [-0.021, 0.019]) {
          const side = power(t + offset);
          expect(side).toBeGreaterThan(0.001 * core);
          expect(side).toBeLessThan(0.5 * core);
        }
        expect(loudest(sound, t + 0.04, t + TURN - 0.04)).toBeLessThan(0.001);
      }
      expect(Math.max(...cores)).toBeGreaterThan(1.1 * Math.min(...cores));
    },
  );

  it('chirp up to the merger, as two real black holes', () => {
    const { left, rate } = get('chirp');
    // Count the turns of the wave, a quarter of a second at a time.
    const turns = (at: number) => {
      let count = 0;
      for (let i = Math.round(at * rate); i < (at + 0.25) * rate; i++)
        if ((left[i - 1] ?? 0) < 0 && (left[i] ?? 0) >= 0) count++;
      return count;
    };
    expect(turns(CHIRP - 0.3)).toBeGreaterThan(turns(CHIRP - 1.5));
    expect(turns(CHIRP - 1.5)).toBeGreaterThan(turns(1));
    expect(loudest(get('chirp'), CHIRP - 0.1, CHIRP + 0.1)).toBeGreaterThan(0.6);
  });

  it('settles near 250 Hz after the merger, then fades without a second impact', () => {
    const sound = get('chirp');
    const start = Math.round((CHIRP + 0.14) * RATE);
    const end = start + Math.round(0.1 * RATE);
    const ring = energy(sound, 250, start, end);
    expect(ring).toBeGreaterThan(30 * energy(sound, 58, start, end));
    expect(loudest(sound, CHIRP + 0.5, CHIRP + 0.6)).toBeLessThan(0.01);
  });
});

it('limits peaks before they come', () => {
  const sound = silence(1, RATE);
  for (let i = 0; i < sound.left.length; i++) {
    const loud = i > 9000 && i < 9400 ? 3 : 0.3;
    sound.left[i] = loud * Math.sin(i * 0.2);
    sound.right[i] = -(sound.left[i] ?? 0);
  }
  limit(sound, 0.9);
  expect(peak(sound)).toBeLessThanOrEqual(0.901);
  // Far from the peak, nothing has changed.
  expect(sound.left[2000]).toBeCloseTo(0.3 * Math.sin(400), 3);
});

it('takes any stored volume for what it is, and full volume for nonsense', () => {
  expect(volumeOf(null)).toBe(1);
  expect(volumeOf('0.35')).toBe(0.35);
  expect(volumeOf('0')).toBe(0);
  expect(volumeOf('7')).toBe(1);
  expect(volumeOf('loud')).toBe(1);
});
