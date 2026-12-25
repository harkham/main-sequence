/** Reads the score as the story goes, and tells the mixing desk what to play. */

import type { Cue, Mix } from '../core/score.ts';
import type { Mixer } from './mixer.ts';

/** What a view shows at this instant. */
export interface Scene {
  /** What is playing. A new name is a new story. */
  name: string;
  /** Seconds of the story, and whether they go by. */
  time: number;
  playing: boolean;
  mix: Mix;
  cues: readonly Cue[];
  /** Where the beam of a pulsar is on its way, from 0 to 1. */
  beam?: number;
}

/** Seconds to look ahead, so that a sound starts on time and not on the next frame. */
const AHEAD = 0.09;
/** Seconds of story between two frames that can only be a jump. */
const JUMP = 1.2;
/** Seconds without another jump before the sound follows: a finger may be on the slider. */
const SETTLE = 0.12;

export class Conductor {
  readonly #mixer: Mixer;
  #name = '';
  #time = 0;
  #now = 0;
  #playing = false;
  /** Seconds of story in a second. */
  #pace = 1;
  /** Cues up to this second of the story have been played. */
  #read = 0;
  /** After a jump: where it led, and when to pick up what should be sounding there. */
  #landing: { time: number; at: number; everything: boolean } | null = null;

  constructor(mixer: Mixer) {
    this.#mixer = mixer;
  }

  hear(scene: Scene, now: number) {
    const { name, time, playing, mix, cues } = scene;
    const mixer = this.#mixer;
    const fresh = name !== this.#name;
    const moved = time - this.#time;
    const jumped = fresh || moved < -0.001 || moved > JUMP;

    if (jumped) mixer.hush(now, true);
    else if (!playing && this.#playing) mixer.hush(now, false);
    if (jumped || (playing && !this.#playing)) {
      this.#pace = 1;
      this.#read = time;
      this.#landing = { time, at: now + (fresh ? 0 : SETTLE), everything: jumped };
    } else if (playing && now > this.#now) {
      const pace = moved / (now - this.#now);
      this.#pace += (Math.min(9, Math.max(0.05, pace)) - this.#pace) * 0.25;
    }
    if (this.#landing && playing && now >= this.#landing.at) {
      this.#join(cues, time, now, this.#landing);
      this.#landing = null;
    }

    if (playing) {
      const until = time + AHEAD * this.#pace;
      for (const cue of cues) {
        if (cue.at <= this.#read || cue.at > until) continue;
        const wait = Math.max(0, (cue.at - time) / this.#pace);
        mixer.play(cue, now + wait, 0, this.#end(cue, time, now));
      }
      this.#read = Math.max(this.#read, until);
    }

    mixer.set(playing ? mix : { ...mix, room: mix.room * 0.6 }, now);
    mixer.beat(1.1 * mix.pulse * mix.room, scene.beam, now);
    this.#name = name;
    this.#time = time;
    this.#now = now;
    this.#playing = playing;
  }

  /** When the sound has to fade, on the clock of the speakers. */
  #end({ until }: Cue, time: number, now: number) {
    return until === undefined ? undefined : now + Math.max(0, until - time) / this.#pace;
  }

  /** Starts in the middle of what should already be sounding. */
  #join(
    cues: readonly Cue[],
    time: number,
    now: number,
    { time: landed, everything }: { time: number; everything: boolean },
  ) {
    for (const cue of cues) {
      if (cue.at > landed) break;
      if (cue.until !== undefined && cue.until <= time) continue;
      // After a pause, what rang still rings: only what stopped starts again.
      if (everything || cue.tied)
        this.#mixer.play(cue, now, time - cue.at, this.#end(cue, time, now));
    }
  }
}
