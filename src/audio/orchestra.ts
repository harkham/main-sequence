import { Conductor, type Scene } from './conductor.ts';
import type { Sound } from './dsp.ts';
import { Mixer } from './mixer.ts';

/** Seconds for the sound to come and go with its button. */
const FADE = 0.35;

/** The instruments, the desk and who leads them, on the speakers of the visitor. */
export class Orchestra {
  readonly #ctx: AudioContext;
  readonly #mixer: Mixer;
  readonly #conductor: Conductor;
  #tape: MediaStreamAudioDestinationNode | null = null;
  #resting = 0;

  constructor(ctx: AudioContext) {
    this.#ctx = ctx;
    this.#mixer = new Mixer(ctx);
    this.#mixer.output.gain.value = 0;
    this.#mixer.output.connect(ctx.destination);
    this.#conductor = new Conductor(this.#mixer);
    const worker = new Worker(new URL('./orchestra.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = ({ data }: MessageEvent<{ name: string; sound: Sound }>) =>
      this.#mixer.add(data.name, data.sound, ctx.currentTime);
    // A fast machine can play sounds as they are. No need for more than a studio does.
    worker.postMessage(Math.min(48_000, ctx.sampleRate));
  }

  hear(scene: Scene) {
    if (this.#ctx.state === 'running') this.#conductor.hear(scene, this.#ctx.currentTime);
  }

  async wake() {
    clearTimeout(this.#resting);
    await this.#ctx.resume();
    this.#mixer.volume(1, this.#ctx.currentTime, FADE);
  }

  /** Fades, then gives the sound card back. */
  rest() {
    clearTimeout(this.#resting);
    this.#mixer.volume(0, this.#ctx.currentTime, FADE / 3);
    this.#resting = window.setTimeout(() => void this.#ctx.suspend(), FADE * 2000);
  }

  /** The same sound, for a recording. */
  get track(): MediaStreamTrack | null {
    if (!this.#tape) {
      this.#tape = this.#ctx.createMediaStreamDestination();
      this.#mixer.output.connect(this.#tape);
    }
    return this.#tape.stream.getAudioTracks()[0]?.clone() ?? null;
  }
}
