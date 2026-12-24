import { beforeAll, describe, expect, it } from 'vitest';
import { decibels, limit, peak, pitch, rms, type Sound, silence } from '../src/audio/dsp.ts';
import { AIR, BEAT, BELL, CHIRP, instruments, RISE, WARM } from '../src/audio/instruments.ts';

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
const loops = () =>
  [...bank].filter(([name]) => /^(warm|air|deep|wind|fire|disc|glitter|pulse)/.test(name));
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

  it('are in tune', () => {
    const notes = [
      ...WARM.map((note) => ['warm', note] as const),
      ...AIR.map((note) => ['air', note] as const),
      ...BELL.map((note) => ['bell', note] as const),
    ];
    for (const [name, note] of notes) {
      const sound = get(name + note);
      // The bandwidth of a choir spreads its energy: compare whole semitones.
      const around = (centre: number) => {
        let sum = 0;
        for (let cents = -40; cents <= 40; cents += 2)
          sum += energy(sound, pitch(centre + cents / 100), 0, 60_000);
        return sum;
      };
      const right = around(note);
      expect(right, `${name}${note}`).toBeGreaterThan(20 * around(note - 1));
      expect(right, `${name}${note}`).toBeGreaterThan(20 * around(note + 1));
    }
  }, 30_000);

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
    expect(correlation(get('warm34'))).toBeGreaterThan(0.8);
    expect(correlation(get('air70'))).toBeLessThan(0.3);
  });

  it('hold their breath before the blast, and hit at once', () => {
    const riser = get('riser');
    expect(loudest(riser, RISE - 0.5, RISE - 0.2)).toBeGreaterThan(0.3);
    expect(loudest(riser, RISE - 0.1, RISE)).toBeLessThan(0.001);
    const boom = get('boom');
    expect(loudest(boom, 0, 0.015)).toBeGreaterThan(0.6);
    // It rolls on for seconds, and small speakers hear it too.
    expect(decibels(loudest(boom, 3, 3.5))).toBeGreaterThan(-24);
    expect(energy(boom, 116, 0, RATE)).toBeGreaterThan(1e-7);
  });

  it('turn the pulsar at the speed of the real one', () => {
    expect(BEAT).toBeCloseTo(0.714, 3);
    const { left, rate } = get('pulse');
    expect(left.length / rate).toBeCloseTo(4 * BEAT, 3);
    for (const beat of [0, 1, 2, 3]) {
      const after = loudest(get('pulse'), beat * BEAT, beat * BEAT + 0.04);
      const before = loudest(get('pulse'), beat * BEAT + 0.4, beat * BEAT + 0.5);
      expect(after).toBeGreaterThan(2 * before);
    }
  });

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

  it('answer in a large space, as loud as what they are given', () => {
    const space = get('space');
    const gains = [320, 450, 640, 900, 1250, 1800].map((f) => {
      let sum = 0;
      for (let i = 0; i < 12; i++) sum += energy(space, f * (0.94 + 0.01 * i));
      return (sum / 12) * space.left.length ** 2;
    });
    const mean = gains.reduce((sum, gain) => sum + gain, 0) / gains.length;
    expect(Math.abs(10 * Math.log10(mean))).toBeLessThan(4);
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
