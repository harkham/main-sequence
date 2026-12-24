/**
 * The mixing desk, made of Web Audio nodes. It turns levels into sound and knows
 * nothing about stars. The time is always given to it, so that it can also mix a
 * whole film faster than real time, for the tests.
 */

import type { Body, Cue, Mix } from '../core/score.ts';
import { pitch, type Sound } from './dsp.ts';
import { AIR, BEAT, BELL, WARM } from './instruments.ts';

/** Seconds for a chord to melt into the next one. */
const MELT = 1.3;
/** Seconds for a level to follow the picture. */
const FOLLOW = 0.12;

interface Voice {
  note: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface Playing {
  source: AudioBufferSourceNode;
  gain: GainNode;
  tied: boolean;
  ends: number;
}

const nearest = (notes: readonly number[], note: number) =>
  notes.reduce((best, n) => (Math.abs(n - note) < Math.abs(best - note) ? n : best));
const speed = (from: number, to: number) => pitch(to) / pitch(from);

export class Mixer {
  readonly output: GainNode;
  readonly #ctx: BaseAudioContext;
  readonly #buffers = new Map<string, AudioBuffer>();
  readonly #room: GainNode;
  readonly #front: GainNode;
  readonly #echo: GainNode;
  readonly #space: ConvolverNode;
  readonly #tail: GainNode;
  readonly #warm: { colour: BiquadFilterNode; level: GainNode; voices: Voice[]; notes: string };
  readonly #air: { colour: BiquadFilterNode; level: GainNode; voices: Voice[]; notes: string };
  readonly #bells: BiquadFilterNode;
  readonly #repeats: GainNode;
  readonly #gust: BiquadFilterNode;
  readonly #loops = new Map<string, GainNode>();
  readonly #pair: { gain: GainNode; pan: StereoPannerNode; source?: AudioBufferSourceNode }[];
  #pulse: { source: AudioBufferSourceNode; gain: GainNode; from: number } | null = null;
  #playing: Playing[] = [];
  /** The last value asked of each knob: most frames change nothing. */
  readonly #asked = new Map<AudioParam, number>();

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

    this.#space = ctx.createConvolver();
    this.#space.normalize = false;
    this.#tail = gain(1, floor);
    this.#space.connect(this.#tail);
    this.#echo = gain(1, this.#space);
    this.#front = gain(1, floor);
    this.#room = gain(1, floor);
    const roomEcho = gain(0.32, this.#echo);
    this.#room.connect(roomEcho);

    const choir = (q: number) => {
      const level = gain(0, this.#room);
      return { level, colour: filter('lowpass', 800, q, level), voices: [], notes: '' };
    };
    this.#warm = choir(0.4);
    this.#air = choir(0.3);

    // Commits, with an echo that jumps from one ear to the other.
    const bells = gain(1, floor);
    bells.connect(gain(0.5, this.#echo));
    this.#repeats = gain(0.34, bells);
    this.#bells = filter('lowpass', 6000, 0.5, bells);
    const merger = ctx.createChannelMerger(2);
    const left = ctx.createDelay(2);
    const right = ctx.createDelay(2);
    left.delayTime.value = right.delayTime.value = 0.75 * BEAT;
    const softer = filter('lowpass', 2300, 0.4, left);
    this.#bells.connect(softer);
    left.connect(right);
    right.connect(gain(0.36, softer));
    left.connect(merger, 0, 0);
    right.connect(merger, 0, 1);
    merger.connect(this.#repeats);

    this.#gust = filter('bandpass', 500, 0.55, this.#room);
    for (const name of ['deep', 'wind', 'fire', 'disc', 'glitter'])
      this.#loops.set(name, gain(0, name === 'wind' ? this.#gust : this.#room));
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
    if (name === 'space') this.#space.buffer = buffer;
    const loop = this.#loops.get(name);
    if (loop) this.#loop(buffer, 1, now).connect(loop);
    if (name === 'warm46') {
      for (const [i, voice] of this.#pair.entries()) {
        voice.source = this.#loop(buffer, 1, now, i * 2.1);
        voice.source.connect(voice.gain);
      }
    }
    // A better sample than the one in use may have come.
    this.#warm.notes = this.#air.notes = '';
  }

  has(name: string) {
    return this.#buffers.has(name);
  }

  #loop(buffer: AudioBuffer, rate: number, now: number, offset = 0) {
    const source = this.#ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = rate;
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

  /** Voices that stay keep singing, the others come and go softly. */
  #sing(
    choir: { colour: BiquadFilterNode; voices: Voice[]; notes: string },
    name: string,
    samples: readonly number[],
    notes: readonly number[],
    now: number,
  ) {
    const key = notes.join();
    if (key === choir.notes) return;
    const ready = samples.filter((note) => this.#buffers.has(name + note));
    if (!ready.length) return;
    choir.notes = key;
    const missing = [...notes];
    const kept: Voice[] = [];
    for (const voice of choir.voices) {
      const at = missing.indexOf(voice.note);
      if (at >= 0) {
        missing.splice(at, 1);
        kept.push(voice);
        continue;
      }
      voice.gain.gain.setTargetAtTime(0, now, MELT / 3);
      voice.source.stop(now + MELT * 2.5);
    }
    for (const note of missing) {
      const from = nearest(ready, note);
      const buffer = this.#buffers.get(name + from);
      if (!buffer) continue;
      const gain = this.#ctx.createGain();
      gain.connect(choir.colour);
      gain.gain.setValueAtTime(0, now);
      // Low notes carry the chord, high ones colour it.
      gain.gain.setTargetAtTime(note < 40 ? 1.15 : note > 66 ? 0.72 : 0.9, now, MELT / 3);
      const source = this.#loop(buffer, speed(from, note), now, note * 0.77);
      source.connect(gain);
      kept.push({ note, source, gain });
    }
    choir.voices = kept;
  }

  /** Everything that lasts. */
  set(mix: Mix, chord: { warm: readonly number[]; air: readonly number[] }, now: number) {
    this.#sing(this.#warm, 'warm', WARM, chord.warm, now);
    this.#sing(this.#air, 'air', AIR, chord.air, now);
    this.#turn(this.#warm.level.gain, mix.warm / Math.sqrt(chord.warm.length), now, 0.3);
    this.#turn(this.#air.level.gain, mix.air / Math.sqrt(chord.air.length), now, 0.3);
    this.#turn(this.#warm.colour.frequency, mix.colour, now, 0.2);
    this.#turn(this.#air.colour.frequency, Math.min(11_000, 700 + mix.colour * 3), now, 0.2);
    this.#turn(this.#bells.frequency, Math.min(12_000, 2400 + mix.colour * 2.6), now, 0.2);
    this.#turn(this.#gust.frequency, mix.gust, now, 0.08);
    for (const [name, loop] of this.#loops)
      this.#turn(loop.gain, mix[name as 'deep' | 'wind' | 'fire' | 'disc' | 'glitter'], now);
    // The blast is there at once. What it covers comes back slowly.
    this.#turn(this.#room.gain, mix.room, now, mix.room < 0.3 ? 0.03 : 0.12);
    // Even the walls hold their breath before a blast.
    this.#turn(this.#tail.gain, mix.room < 0.2 ? mix.room * 5 : 1, now, 0.02);
    this.#circle(mix.pair, now);
  }

  #circle(pair: Mix['pair'], now: number) {
    for (const [i, voice] of this.#pair.entries()) {
      const body: Body | undefined = pair?.[i];
      this.#turn(voice.gain.gain, body?.level ?? 0, now);
      if (!body) continue;
      this.#turn(voice.pan.pan, body.pan, now, 0.05);
      if (voice.source) this.#turn(voice.source.playbackRate, speed(46, body.note), now, 0.06);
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
    const wanted = (phase ?? 0) * buffer.duration;
    if (this.#pulse && phase !== undefined) {
      const heard = (now - this.#pulse.from) % buffer.duration;
      const late = Math.abs(
        ((heard - wanted + 1.5 * buffer.duration) % buffer.duration) - buffer.duration / 2,
      );
      // The picture can stall. Then the sound waits for it, without a jump.
      if (late > 0.07) {
        this.#pulse.gain.gain.setTargetAtTime(0, now, 0.03);
        this.#pulse.source.stop(now + 0.2);
        this.#pulse = null;
      }
    }
    if (!this.#pulse) {
      const gain = this.#ctx.createGain();
      gain.connect(this.#room);
      gain.gain.setValueAtTime(0, now);
      const source = this.#loop(buffer, 1, now, wanted);
      source.connect(gain);
      this.#pulse = { source, gain, from: now - wanted };
    }
    this.#turn(this.#pulse.gain.gain, level, now, 0.06);
  }

  /** One note, for commits and for chimes. */
  ring(note: number, level: number, pan: number, now: number) {
    this.#start('bell', { level, note, pan }, now, this.#bells);
  }

  /** `late` is how many seconds ago it should have started. */
  play(cue: Cue, now: number, late = 0) {
    this.#start(cue.sound, cue, now, this.#front, late);
  }

  #start(
    sound: string,
    { level, note, pan = 0, rate = 1, echo = 0, from = 0, tied = false }: Omit<Cue, 'at' | 'sound'>,
    now: number,
    to: AudioNode,
    late = 0,
  ) {
    let name = sound;
    if (sound === 'bell') {
      const ready = BELL.filter((n) => this.#buffers.has(`bell${n}`));
      if (!ready.length) return;
      const sample = nearest(ready, note ?? 70);
      name = `bell${sample}`;
      rate *= speed(sample, note ?? 70);
    }
    const buffer = this.#buffers.get(name);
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
    source.connect(gain).connect(panner).connect(to);
    if (echo) {
      const send = this.#ctx.createGain();
      send.gain.value = echo;
      panner.connect(send).connect(this.#echo);
    }
    source.start(now, Math.max(0, offset));
    const ends = now + (buffer.duration - offset) / rate;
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
