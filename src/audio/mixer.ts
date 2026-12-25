/**
 * The mixing desk, made of Web Audio nodes. It turns levels into sound and knows
 * nothing about stars. The time is always given to it, so that it can also mix a
 * whole film faster than real time, for the tests.
 */

import { type Body, type Cue, type Mix, TURN } from '../core/score.ts';
import type { Sound } from './dsp.ts';

/** Seconds for a level to follow the picture. */
const FOLLOW = 0.12;
/** The same, for a sound that is left behind. */
const LEAVE = 0.22;

type Loop = 'deep' | 'wind' | 'fire' | 'disc';

interface Playing {
  source: AudioBufferSourceNode;
  gain: GainNode;
  tied: boolean;
  ends: number;
}

export class Mixer {
  readonly output: GainNode;
  readonly #ctx: BaseAudioContext;
  readonly #buffers = new Map<string, AudioBuffer>();
  readonly #room: GainNode;
  readonly #front: GainNode;
  readonly #gust: BiquadFilterNode;
  readonly #boil: BiquadFilterNode;
  readonly #loops = new Map<Loop, { gain: GainNode; source?: AudioBufferSourceNode }>();
  readonly #pair: { gain: GainNode; pan: StereoPannerNode; source?: AudioBufferSourceNode }[];
  #pulse: { source: AudioBufferSourceNode; gain: GainNode; from: number } | null = null;
  #playing: Playing[] = [];
  /** The last value asked of each knob: most frames change nothing. */
  readonly #asked = new WeakMap<AudioParam, number>();

  constructor(ctx: BaseAudioContext) {
    this.#ctx = ctx;
    const gain = (value: number, to?: AudioNode) => {
      const node = ctx.createGain();
      node.gain.value = value;
      if (to) node.connect(to);
      return node;
    };
    const filter = (type: BiquadFilterType, frequency: number, q: number, to: AudioNode) => {
      const node = ctx.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      node.Q.value = q;
      node.connect(to);
      return node;
    };

    // Peaks bend instead of breaking. Below three quarters, nothing is touched.
    const guard = ctx.createWaveShaper();
    guard.curve = Float32Array.from({ length: 8193 }, (_, i) => {
      const x = (i / 4096 - 1) * 4;
      const over = Math.abs(x) - 0.75;
      return over <= 0 ? x : Math.sign(x) * (0.75 + 0.2 * Math.tanh(over / 0.2));
    });
    guard.oversample = '2x';
    this.output = gain(1);
    guard.connect(this.output);
    // The curve covers four times the range of a speaker, and the mix is a little
    // louder than its parts. What no speaker plays only takes room.
    const floor = filter('highpass', 24, 0.7, gain(1.35 / 4, guard));

    this.#front = gain(1, floor);
    this.#room = gain(1, floor);
    this.#gust = filter('bandpass', 500, 0.55, this.#room);
    this.#boil = filter('lowpass', 800, 0.5, this.#room);
    for (const [name, to] of [
      ['deep', this.#room],
      ['wind', this.#gust],
      ['fire', this.#boil],
      ['disc', this.#room],
    ] as const)
      this.#loops.set(name, { gain: gain(0, to) });
    this.#pair = [0, 1].map(() => {
      const pan = ctx.createStereoPanner();
      pan.connect(this.#room);
      return { gain: gain(0, pan), pan };
    });
  }

  /** Instruments come one by one, as they are computed. */
  add(name: string, { rate, left, right }: Sound, now: number) {
    const buffer = this.#ctx.createBuffer(2, left.length, rate);
    buffer.copyToChannel(left, 0);
    buffer.copyToChannel(right, 1);
    this.#buffers.set(name, buffer);
    if (name === 'deep' || name === 'wind' || name === 'fire' || name === 'disc') {
      const loop = this.#loops.get(name);
      if (loop) {
        loop.source = this.#loop(buffer, now);
        loop.source.connect(loop.gain);
      }
    }
    // Two different stretches of the existing gas noise follow the orbit.
    if (name === 'wind') {
      for (const [i, voice] of this.#pair.entries()) {
        voice.source = this.#loop(buffer, now, 0.9 + i * 2.1);
        voice.source.connect(voice.gain);
      }
    }
  }

  #loop(buffer: AudioBuffer, now: number, offset = 0) {
    const source = this.#ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.start(now, offset % buffer.duration);
    return source;
  }

  #turn(knob: AudioParam, value: number, now: number, seconds = FOLLOW) {
    const before = this.#asked.get(knob);
    if (
      before !== undefined &&
      Math.abs(value - before) <= 0.004 * Math.max(0.02, Math.abs(before))
    )
      return;
    this.#asked.set(knob, value);
    knob.setTargetAtTime(value, now, seconds);
  }

  /** Everything that lasts. */
  set(mix: Mix, now: number) {
    this.#turn(this.#boil.frequency, mix.colour, now, 0.15);
    this.#turn(this.#gust.frequency, mix.gust, now, 0.08);
    for (const [name, { source, gain }] of this.#loops) {
      // Start the fade when the worker delivers the buffer, even on a slow device.
      if (!source) continue;
      this.#turn(gain.gain, mix[name], now);
      if (name !== 'wind') {
        // Let the surface slow down with the core, keeping the hiss in earshot.
        const speed = name === 'fire' ? Math.sqrt(mix.speed) : mix.speed;
        this.#turn(source.playbackRate, speed, now, 0.2);
      }
    }
    // The blast is there at once. What it covers comes back slowly.
    this.#turn(this.#room.gain, mix.room, now, mix.room < 0.3 ? 0.03 : 0.12);
    this.#circle(mix.pair, now);
  }

  #circle(pair: Mix['pair'], now: number) {
    for (const [i, voice] of this.#pair.entries()) {
      if (!voice.source) continue;
      const body: Body | undefined = pair?.[i];
      this.#turn(voice.gain.gain, body?.level ?? 0, now);
      if (!body) continue;
      this.#turn(voice.pan.pan, body.pan, now, 0.05);
      this.#turn(voice.source.playbackRate, body.speed, now, 0.06);
    }
  }

  /**
   * A pulsar. `phase` is how far its beam is on the way to the next sweep, from 0 to
   * 1, or nothing when the picture does not turn.
   */
  beat(level: number, phase: number | undefined, now: number) {
    const buffer = this.#buffers.get('pulse');
    if (!buffer) return;
    if (level < 0.01) {
      if (!this.#pulse) return;
      this.#pulse.gain.gain.setTargetAtTime(0, now, 0.1);
      this.#pulse.source.stop(now + 0.6);
      this.#pulse = null;
      return;
    }
    const wanted = (phase ?? 0) * TURN;
    if (this.#pulse && phase !== undefined) {
      const heard = (now - this.#pulse.from) % TURN;
      const late = Math.abs(((heard - wanted + 1.5 * TURN) % TURN) - TURN / 2);
      // A moving camera slowly shifts the sweep. Correct small differences in
      // the silent gap. After a stall, catch up immediately with a short fade.
      const between = phase > 0.25 && phase < 0.5;
      if (late > 0.07 || (between && late > 0.006)) {
        this.#pulse.gain.gain.setTargetAtTime(0, now, 0.03);
        this.#pulse.source.stop(now + 0.2);
        this.#pulse = null;
      }
    }
    if (!this.#pulse) {
      const gain = this.#ctx.createGain();
      gain.connect(this.#room);
      gain.gain.setValueAtTime(0, now);
      const source = this.#loop(buffer, now, wanted);
      source.connect(gain);
      this.#pulse = { source, gain, from: now - wanted };
    }
    this.#turn(this.#pulse.gain.gain, level, now, 0.06);
  }

  /** `late` is how many seconds ago it should have started, `end` when it has to fade. */
  play(cue: Cue, now: number, late = 0, end = Infinity) {
    const { sound, level, pan = 0, rate = 1, from = 0, tied = false } = cue;
    const buffer = this.#buffers.get(sound);
    if (!buffer) return;
    const offset = from + late * rate;
    if (offset > buffer.duration - 0.05) return;
    const source = this.#ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = this.#ctx.createGain();
    // What starts in the middle must not click.
    const middle = offset > 0.01;
    gain.gain.setValueAtTime(middle ? 0 : level, now);
    if (middle) gain.gain.linearRampToValueAtTime(level, now + 0.06);
    const panner = this.#ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    source.connect(gain).connect(panner).connect(this.#front);
    source.start(now, Math.max(0, offset));
    let ends = now + (buffer.duration - offset) / rate;
    if (end < ends) {
      gain.gain.setTargetAtTime(0, Math.max(end, now + 0.06), LEAVE);
      ends = Math.min(ends, end + 8 * LEAVE);
      source.stop(ends);
    }
    this.#playing = this.#playing.filter((p) => p.ends > now);
    this.#playing.push({ source, gain, tied, ends });
  }

  /** The story stops, or jumps: what was going on fades. `all` also takes what rings. */
  hush(now: number, all: boolean) {
    this.#playing = this.#playing.filter((playing) => {
      if (!all && !playing.tied) return true;
      playing.gain.gain.cancelScheduledValues(now);
      playing.gain.gain.setTargetAtTime(0, now, all ? 0.09 : 0.05);
      playing.source.stop(Math.max(now + 0.5, 0));
      return false;
    });
  }

  volume(level: number, now: number, seconds = 0.12) {
    this.output.gain.cancelScheduledValues(now);
    this.output.gain.setTargetAtTime(level, now, seconds);
  }
}
