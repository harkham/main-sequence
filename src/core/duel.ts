import { formatCount, plural } from './format.ts';
import type { Life } from './life.ts';
import { clamp, lerp, smoothstep } from './physics.ts';
import {
  FINISH,
  IMPACT,
  type Motion,
  type Outcome,
  outcome,
  pairAt,
  quicken,
  SEPARATION,
  TOUCH,
  touchOf,
} from './studio.ts';
import { WEEK } from './types.ts';

/**
 * A duel is a collision with a story before it. For half a minute the last three years
 * of both projects decide which star pulls harder. Then the film of the collision takes
 * over, from the moment `FALL`, and the star that leads swallows the other.
 */
export const FALL = 28;
export const DUEL_END = FALL + FINISH;
/** The calendar runs out just before the impact, so the last week can still turn it around. */
export const LAST_WEEK = FALL + 5.4;
export const REVEAL = FALL + IMPACT + 0.7;

/** A commit pulls half as much 13 weeks later. */
const HALF_LIFE = 13;
const DECAY = 2 ** (-1 / HALF_LIFE);
const WEEKS = 154;
/** A lead that does not last this long, or stays this thin, is not worth a headline. */
const LASTING = 3;
const THIN = 0.01;
/** Seconds that a text stays, at least, and between two that nothing important calls for. */
const READ = 2.4;
const CALM = 4.4;

/** Seconds that the balance takes to follow the calendar. */
const EASE = 0.4;

export type Side = 0 | 1;
type Pair = readonly [Life, Life];
type Two<T> = readonly [T, T];
const other = (side: Side): Side => (side ? 0 : 1);

/** Weeks on GitHub start on Sundays. The epoch was a Thursday. */
const SUNDAY = 3 * 86400;
const toWeek = (seconds: number) => Math.floor((seconds - SUNDAY) / WEEK);

/**
 * Both stars live through the same Sundays. The week in progress does not count, unless
 * a project is brand new, nor does the silence after both have stopped.
 */
function calendar(pair: Pair) {
  const starts = pair.map(({ history }) => toWeek(history.startWeek));
  const last = Math.max(
    ...pair.map((l) => toWeek(l.history.startWeek) + l.tracks.commits.findLastIndex((c) => c > 0)),
  );
  const complete = Math.min(...pair.map(({ history }) => toWeek(history.fetchedAt))) - 1;
  const end = Math.min(last, Math.max(complete, ...starts));
  return { start: Math.max(Math.min(...starts), end - WEEKS + 1), end };
}

interface Camp {
  name: string;
  /** Commits of a week, before the film as well. */
  commits(week: number): number;
  releases: readonly { tag: string; week: number }[];
  /** For each week of the film: commits so far, each with the weight it has left. */
  pull: Float64Array;
  /** 0 to 1: how busy the week is, next to the busiest one of the film. */
  pace: Float64Array;
}

function campOf(life: Life, name: string, start: number, end: number): Camp {
  const first = toWeek(life.history.startWeek) - start;
  const commits = (week: number) => life.tracks.commits[week - first] ?? 0;
  const pull = new Float64Array(end - start + 1);
  const pace = new Float64Array(pull.length);
  let sum = 0;
  for (let week = Math.min(0, first); week < pull.length; week++) {
    sum = sum * DECAY + commits(week);
    if (week < 0) continue;
    pull[week] = sum;
    pace[week] = commits(week);
  }
  const busiest = Math.max(1, ...pace);
  return {
    name,
    commits,
    releases: life.history.releases.map(({ tag, week }) => ({ tag, week: week + first })),
    pull,
    pace: pace.map((n) => Math.sqrt(n / busiest)),
  };
}

/** The part of the whole pull that belongs to the first star. */
const shareOf = ([a, b]: Two<Camp>, week: number) => {
  const [p, q] = [a.pull[week] ?? 0, b.pull[week] ?? 0];
  return p + q > 0 ? p / (p + q) : 0.5;
};

interface Upset {
  week: number;
  side: Side;
  /** Second at which the balance crosses the middle. */
  at: number;
}

/** Each time the lead changes hands for good, or at least for a while. */
function upsetsOf(shares: Float64Array) {
  const upsets: Omit<Upset, 'at'>[] = [];
  let leader: Side | undefined;
  for (const [week, share] of shares.entries()) {
    const side: Side = share > 0.5 ? 0 : 1;
    if (share === 0.5 || side === leader) continue;
    if (leader === undefined) {
      leader = side;
      continue;
    }
    const next = [...shares.subarray(week, week + LASTING)];
    if (!next.every((s) => (side ? s < 0.5 : s > 0.5))) continue;
    // The last week decides, however thin the lead.
    const over = week + LASTING > shares.length;
    if (!over && Math.max(...next.map((s) => Math.abs(s - 0.5))) < THIN) continue;
    leader = side;
    upsets.push({ week, side });
  }
  return upsets;
}

/** The second at which each week begins. It slows down when the lead changes, and at the end. */
function clockOf(weeks: number, upsets: readonly Pick<Upset, 'week'>[]) {
  const clock = new Float64Array(weeks);
  for (let week = 1; week < weeks; week++) {
    const slow = week > weeks - 6 || upsets.some((u) => week > u.week - 1 && week <= u.week + 3);
    clock[week] = (clock[week - 1] ?? 0) + (slow ? 4 : 1);
  }
  const total = clock[weeks - 1] || 1;
  return clock.map((at) => (at / total) * LAST_WEEK);
}

/** Where a moment falls in an array of increasing numbers. */
function find(clock: Float64Array, time: number) {
  let low = 0;
  let high = clock.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((clock[middle] ?? 0) <= time) low = middle;
    else high = middle - 1;
  }
  const from = clock[low] ?? 0;
  const to = clock[low + 1] ?? from;
  return low + (to > from ? clamp((time - from) / (to - from)) : 0);
}

const sample = (values: Float64Array, at: number) => {
  const i = Math.floor(at);
  const from = values[i] ?? 0;
  return lerp(from, values[i + 1] ?? from, at - i);
};

/** The live balance eases from one week to the next, as a mass that has to move. */
function shareAt({ shares, clock }: { shares: Float64Array; clock: Float64Array }, time: number) {
  let sum = 0;
  for (let i = 0; i < 5; i++)
    sum += sample(shares, find(clock, clamp(time - (EASE * i) / 4, 0, time)));
  return sum / 5;
}

/** The headline must not come before the bar says the same, nor after. */
function crossing(shares: Float64Array, clock: Float64Array, { week, side }: Omit<Upset, 'at'>) {
  const leads = (time: number) => (shareAt({ shares, clock }, time) > 0.5 ? 0 : 1) === side;
  let at = (clock[week] ?? 0) + EASE;
  while (at > 0.01 && leads(at - 0.01)) at -= 0.01;
  return at;
}

const MONTH = 4;
/** Commits of the `weeks` that end with this one. Old statistics are spread, hence fractions. */
const sumOf = (camp: Camp, week: number, weeks: number) => {
  let sum = 0;
  for (let i = 0; i < weeks; i++) sum += camp.commits(week - i);
  return sum;
};
const versionOf = (tag: string) => /\d+\.[\w.-]+$/.exec(tag)?.[0] ?? tag;

/** Why the pull of `side` grows against the other one, from what both did that month. */
export function reason(camps: Two<Camp>, side: Side, week: number) {
  const [mine, theirs] = [camps[side], camps[other(side)]];
  const month = (camp: Camp) => Math.round(sumOf(camp, week, MONTH));
  /** What four weeks were worth during the quarter before them. */
  const usual = (camp: Camp) =>
    Math.round((sumOf(camp, week - MONTH, HALF_LIFE) * MONTH) / HALF_LIFE);
  const [now, before] = [month(mine), usual(mine)];
  const [against, past] = [month(theirs), usual(theirs)];
  if (against === 0)
    return now === 0
      ? 'Neither made a commit in 4 weeks. Only their past still pulls.'
      : past === 0
        ? `${theirs.name} has been silent for months. ${mine.name} made ${plural(now, 'commit')} in 4 weeks.`
        : `${theirs.name} made no commit in 4 weeks, so its pull fades. ${mine.name} made ${formatCount(now)}.`;
  const surge = now / Math.max(1, before);
  const slump = against / Math.max(1, past);
  if (surge >= 1.2 && surge * slump >= 1) {
    const release = mine.releases.findLast((r) => r.week <= week + 1 && r.week >= week - MONTH);
    const around = release ? ` around the release of ${versionOf(release.tag)}` : '';
    return `${plural(now, 'commit')} in 4 weeks${around}, up from ${formatCount(before)}. ${theirs.name} made ${formatCount(against)}.`;
  }
  if (slump <= 0.8)
    return `${theirs.name} slows down: ${plural(against, 'commit')} in 4 weeks, down from ${formatCount(past)}. ${mine.name} made ${formatCount(now)}.`;
  if (now === 0)
    return `The old commits of ${theirs.name} weigh less every week, and it only made ${formatCount(against)} new ones.`;
  if (now > 1.15 * against)
    return `${mine.name} keeps a faster pace: ${plural(now, 'commit')} in 4 weeks, against ${formatCount(against)} for ${theirs.name}.`;
  return `A steady pace on both sides: ${plural(now, 'commit')} in 4 weeks for ${mine.name}, ${formatCount(against)} for ${theirs.name}.`;
}

export interface Beat {
  /** Second of the film. */
  at: number;
  /** Who leads, if the title says so. */
  leader: Side | null;
  title: string;
  text: string;
}

/** The live commentary: every change of leader, and what happens in between. */
function storyOf(
  camps: Two<Camp>,
  shares: Float64Array,
  upsets: readonly Upset[],
  clock: Float64Array,
  end: Outcome,
): Beat[] {
  const last = shares.length - 1;
  const share = (week: number) => shares[week] ?? 0.5;
  const leader = (week: number): Side => (share(week) >= 0.5 ? 0 : 1);
  const margin = (week: number) => Math.abs(share(week) - 0.5);
  const name = (side: Side) => camps[side].name;

  const rule: Beat = {
    at: 0,
    leader: null,
    title: 'Commits are gravity',
    text: 'Each one adds to the pull of its star, and weighs half as much 13 weeks later.',
  };
  const beats = [rule];
  let said = 0;
  for (let week = 1; week < last; week++) {
    const at = clock[week] ?? 0;
    const upset = upsets.find((u) => u.week === week);
    if (upset) {
      const { side } = upset;
      beats.push({
        at: upset.at,
        leader: side,
        title: `${name(side)} takes the lead`,
        text: reason(camps, side, week),
      });
      said = week;
      continue;
    }
    const next = upsets.find((u) => u.week > week);
    const free = (next ? (clock[next.week] ?? 0) : LAST_WEEK) - at;
    const since = at - (beats.at(-1)?.at ?? 0);
    if (since < CALM || free < READ) continue;
    const ahead = leader(week);
    if (beats.length === 1) {
      const quarter = (side: Side) => Math.round(sumOf(camps[side], week, HALF_LIFE));
      const behind = other(ahead);
      const [more, less] = [formatCount(quarter(ahead)), formatCount(quarter(behind))];
      const text =
        quarter(ahead) >= quarter(behind)
          ? `${more} commits in the last 13 weeks, against ${less} for ${name(behind)}.`
          : `Its busy past still counts. But over the last 13 weeks, ${name(behind)} made ${less} commits, and ${name(ahead)} ${more}.`;
      beats.push({ at, leader: ahead, title: `${name(ahead)} pulls harder`, text });
      said = week;
      continue;
    }
    const gain = margin(week) - margin(said);
    // Nothing new: leave the stars alone for a while.
    if (Math.abs(gain) < 0.02 && since < 2 * CALM) continue;
    const closer = gain < 0 && Math.abs(gain) >= 0.02;
    const side = closer ? other(ahead) : ahead;
    const does = closer ? 'closes in' : gain >= 0.02 ? 'pulls away' : 'holds on';
    beats.push({
      at,
      leader: closer ? null : ahead,
      title: `${name(side)} ${does}`,
      text: reason(camps, side, week),
    });
    said = week;
  }

  const even = share(last) === 0.5;
  const winner = leader(last);
  const [won, lost] = [name(winner), name(other(winner))];
  const champion = even ? null : winner;
  const part = `${percentages(share(last))[winner]}% of the pull`;
  const upset = !even && upsets.find((u) => u.week === last);
  beats.push(
    {
      at: upset ? upset.at : LAST_WEEK + EASE,
      leader: champion,
      title: upset ? `${won} takes the lead in the last week` : 'No way back',
      text: even
        ? 'The calendar is over, and both stars pull just as hard.'
        : upset || margin(last) - margin(said) > 0.05
          ? reason(camps, winner, last)
          : `The calendar is over, and ${won} holds ${part}.`,
    },
    {
      at: REVEAL,
      leader: champion,
      title: even ? 'A draw' : `${won} wins`,
      text: even
        ? 'Not one commit apart. They become a single star.'
        : `${ENDINGS[end](won, lost)} It ends with ${part}.`,
    },
  );
  return beats;
}

const ENDINGS: Record<Outcome, (won: string, lost: string) => string> = {
  'Stellar merger': (won, lost) => `${lost} feeds a larger star, and ${won} gives it its name.`,
  'Core collapse': (won, lost) => `${won} swallowed ${lost}, and collapsed under so much mass.`,
  Kilonova: (won, lost) => `${won} swallowed ${lost} in a flash of gold and platinum.`,
  'Tidal disruption': (won, lost) => `${won} tore ${lost} apart, and feeds on what is left.`,
  'Black hole merger': (won, lost) => `The horizon of ${won} closed over ${lost}.`,
};

/** Two whole numbers that always add up to 100. */
export function percentages(share: number): Two<number> {
  const first = Math.round(share * 100);
  return [first, 100 - first];
}

/** Steps of the orbit for each second. */
const FINE = 60;
/** Radians for each time the distance is divided by e, for the gas that spirals in. */
const WINDING = 5.2;

/** A hole always tears a star that loses. A star that wins swallows the hole, and collapses. */
function endOf(pair: Pair, winner: Side | null): Outcome {
  const states = pairAt(...pair, 1);
  const end = outcome(...states);
  if (end !== 'Tidal disruption' || winner === null) return end;
  return states[winner].remnant === 'black-hole' ? end : 'Core collapse';
}

export function planDuel(pair: Pair) {
  const repos = pair.map(({ history }) => history.repo);
  const short = repos.map((repo) => repo.split('/')[1] ?? repo);
  const names = short[0] === short[1] ? repos : short;
  const { start, end: finish } = calendar(pair);
  const camps: Two<Camp> = [
    campOf(pair[0], names[0] ?? '', start, finish),
    campOf(pair[1], names[1] ?? '', start, finish),
  ];
  const shares = Float64Array.from({ length: finish - start + 1 }, (_, i) => shareOf(camps, i));
  const turns = upsetsOf(shares);
  const clock = clockOf(shares.length, turns);
  const upsets = turns.map((turn) => ({ ...turn, at: crossing(shares, clock, turn) }));
  const final = shares.at(-1) ?? 0.5;
  const winner: Side | null = final === 0.5 ? null : final > 0.5 ? 0 : 1;
  const end = endOf(pair, winner);
  return {
    names: [camps[0].name, camps[1].name] as const,
    start,
    camps,
    shares,
    clock,
    upsets: upsets.map(({ at, side }) => ({ at, side })),
    beats: storyOf(camps, shares, upsets, clock, end),
    winner,
    end,
  };
}

export type Duel = ReturnType<typeof planDuel>;

/** What the two stars do at a moment of the film. The lead goes from -1 to 1, the first star's. */
export function duelAt(duel: Duel, seconds: number) {
  const time = clamp(seconds, 0, DUEL_END);
  const week = find(duel.clock, Math.min(time, LAST_WEEK));
  const share = shareAt(duel, time);
  const calm = 1 - smoothstep(LAST_WEEK, FALL + TOUCH, time);
  const heat = duel.camps.map(({ pace }) => {
    // Gas takes a moment to flare up, and longer to cool down.
    let light = 0;
    for (let i = 0; i < 6; i++)
      light = Math.max(
        light,
        sample(pace, find(duel.clock, clamp(time - 0.12 * i, 0, LAST_WEEK))) * (1 - i / 6),
      );
    return light * calm;
  });
  const upset = duel.upsets.findLast(({ at }) => at <= time);
  const percent = percentages(share);
  const beat = duel.beats.findLast(({ at }) => at <= time) as Beat;
  // The lead can change hands for a week or two. That is too short to read about.
  const denied = beat.leader !== null && percent[other(beat.leader)] > 50;
  return {
    time,
    /** Seconds of the film of the collision. Negative as long as they only circle. */
    film: time - FALL,
    share,
    percent,
    lead: 2 * share - 1,
    heat: [heat[0] ?? 0, heat[1] ?? 0] as const,
    upset: upset ? { side: upset.side, age: time - upset.at } : null,
    beat: denied ? { ...beat, title: 'Neck and neck' } : beat,
    date: SUNDAY + WEEK * (duel.start + Math.floor(week)),
    over: time >= REVEAL,
  };
}

export type DuelFrame = ReturnType<typeof duelAt>;

/** How much a star swells while it leads. */
export const growth = (lead: number) => lerp(0.6, 1.4, 0.5 + 0.5 * soften(lead));
/** A crushing lead should not hide the other star, nor a slight one go unseen. */
const soften = (lead: number) => Math.tanh(4 * lead);

/**
 * One spiral from the first second to the impact, closer and faster without a pause.
 * The star that leads stays near the middle, and the other has to circle around it.
 *
 * `contact` is the distance at which they touch, and `aim` the angle to show then.
 * The times are those of the collision: negative before the fall.
 */
export function duelOrbit(duel: Duel, contact: number, aim: number) {
  const tidal = duel.end === 'Tidal disruption';
  const touch = tidal ? TOUCH : touchOf(duel.end);
  const whole = FALL + (tidal ? TOUCH + 0.9 : IMPACT);
  const near = clamp(contact, 0.4, 3.4);
  const far = SEPARATION * 1.12;
  const gone = (time: number) => (clamp(time, 0, whole) / whole) ** 1.35;
  const power = Math.log(near / far) / Math.log(1 - gone(FALL + touch));
  const path = (time: number) =>
    tidal ? Math.max(near, far * (1 - gone(time)) ** power) : far * (1 - gone(time)) ** power;
  const angles = new Float64Array((FALL + IMPACT) * FINE + 1);
  for (let i = 1; i < angles.length; i++) {
    const t = (i - 0.5) / FINE;
    const flies = tidal ? 1 - 0.9 * smoothstep(FALL + TOUCH, FALL + IMPACT, t) : 1;
    angles[i] = (angles[i - 1] ?? 0) + (quicken(path(t), 1.75) * flies) / FINE;
  }
  const shift = aim - sample(angles, (FALL + touch) * FINE);
  return (film: number): Motion => {
    const time = clamp(film + FALL, 0, FALL + IMPACT);
    const plunge = smoothstep(tidal ? TOUCH : IMPACT - 1, IMPACT, film);
    const separation = path(time) * (tidal ? 1 - plunge : 1);
    const share = 0.5 - 0.36 * soften(2 * shareAt(duel, time) - 1);
    return {
      angle: shift + sample(angles, time * FINE),
      separation,
      path: path(time),
      winding: WINDING,
      plunge,
      left: separation * share,
      right: -separation * (1 - share),
    };
  };
}
