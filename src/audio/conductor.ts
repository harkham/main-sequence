/** Reads the score as the story goes, and tells the mixing desk what to play. */

import type { Cue, Mix } from '../core/score.ts';
import { chimeAt, chordOf, motifOf, noteAt } from './harmony.ts';
import { BEAT } from './instruments.ts';
import type { Mixer } from './mixer.ts';

/** What a view shows at this instant. */
export interface Scene {
  /** What is playing. A new name is a new story. */
  name: string;
  /** Whose motif to play, if it is not that name. */
  tune?: string;
  /** Seconds of the story, and whether they go by. */
  time: number;
  playing: boolean;
  mix: Mix;
  cues: readonly Cue[];
  /** Commits so far, and how busy the week is, from 0 to 1. */
  commits?: number;
  activity?: number;
  /** Where the beam of a pulsar is on its way, from 0 to 1. */
  beam?: number;
}

/** A sixteenth of the bar: fast enough for a busy week, slow enough to be a tune. */
const STEP = BEAT / 4;
const BAR = 32;
/** Seconds to look ahead, so that a sound starts on time and not on the next frame. */
const AHEAD = 0.09;
/** Seconds of story between two frames that can only be a jump. */
const JUMP = 1.2;
/** Seconds without another jump before the sound follows: a finger may be on the slider. */
const SETTLE = 0.12;

export class Conductor {
  readonly #mixer: Mixer;
  #name = '';
  #tune = '';
  #motif: readonly number[] = [0];
  #time = 0;
  #now = 0;
  #playing = false;
  /** Seconds of story in a second. */
  #pace = 1;
  /** Cues up to this second of the story have been played. */
  #read = 0;
  #step = 0;
  #next = 0;
  #commits = 0;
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
    const { tune = name } = scene;
    if (tune !== this.#tune) this.#motif = motifOf(tune);
    this.#tune = tune;

    if (jumped) mixer.hush(now, true);
    else if (!playing && this.#playing) mixer.hush(now, false);
    if (jumped || (playing && !this.#playing)) {
      this.#pace = 1;
      this.#read = time;
      this.#commits = scene.commits ?? 0;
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
        mixer.play(cue, now + wait);
      }
      this.#read = Math.max(this.#read, until);
    }

    // The tune keeps its own time, whatever the pace of the story.
    if (now > this.#next + 0.3) this.#next = now;
    while (this.#next < now + AHEAD) {
      this.#beat(scene, this.#next);
      this.#next += STEP;
      this.#step++;
    }

    const chord = chordOf(mix.mood, mix.chord ?? Math.floor(this.#step / BAR));
    mixer.set(playing ? mix : { ...mix, room: mix.room * 0.6 }, chord, now);
    mixer.beat(1.4 * mix.pulse * mix.room, scene.beam, now);
    this.#name = name;
    this.#time = time;
    this.#now = now;
    this.#playing = playing;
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
      // After a pause, what rang still rings: only what stopped starts again.
      if (cue.sound !== 'bell' && (everything || cue.tied))
        this.#mixer.play(cue, now, time - cue.at);
    }
  }

  #beat({ mix, playing, commits = 0, activity = 0 }: Scene, at: number) {
    const step = this.#step;
    // The next star of a film starts counting from nothing.
    this.#commits = Math.min(this.#commits, commits);
    if (playing && this.#sound(mix, step, commits, activity, at)) return;
    const chime = mix.chimes > 0.01 && chimeAt(mix.mood, step);
    if (chime) {
      const level = 0.17 * chime.force * mix.chimes * mix.room;
      this.#mixer.ring(chime.note, level, 0.7 * Math.sin(step * 1.7), at);
    }
  }

  /** Commits lead. Between them, the motif goes on by itself, further away. */
  #sound(mix: Mix, step: number, commits: number, activity: number, at: number) {
    const pan = 0.55 * Math.sin(step * 0.61);
    if (mix.melody > 0.01 && commits > this.#commits) {
      const lead = noteAt(mix.mood, this.#motif, step, activity);
      if (lead) {
        this.#mixer.ring(lead.note, 0.3 * lead.force * mix.melody * mix.room, pan, at);
        this.#commits = commits;
        return true;
      }
    }
    const motif = mix.theme > 0.01 && noteAt(mix.mood, this.#motif, step, 0.3);
    if (motif) this.#mixer.ring(motif.note, 0.24 * motif.force * mix.theme * mix.room, -pan, at);
    return !!motif;
  }
}
