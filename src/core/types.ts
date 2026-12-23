/** Seconds in a week. GitHub buckets its statistics by week, and so do we. */
export const WEEK = 604_800;

export interface Contributor {
  login: string;
  commits: number;
  /** Week indices, relative to `History.startWeek`. */
  firstWeek: number;
  lastWeek: number;
}

export interface Release {
  tag: string;
  week: number;
}

/**
 * Everything Main Sequence knows about a repository, in a compact and serialisable
 * form. The simulation is a pure function of this object.
 */
export interface History {
  schema: 1;
  repo: string;
  description: string;
  archived: boolean;
  stars: number;
  language: string | null;
  /** Language name and share of the code, largest first. */
  languages: [name: string, share: number][];
  /** Unix time, in seconds, of the first week that has a commit. */
  startWeek: number;
  /** Unix time, in seconds, at which the data was read. */
  fetchedAt: number;
  /** Commits on the default branch, including the ones GitHub cannot attribute. */
  totalCommits: number;
  commits: number[];
  additions: number[];
  deletions: number[];
  authors: number[];
  /** GitHub stops counting lines above 10,000 commits. */
  hasLineStats: boolean;
  contributorCount: number;
  /** The most active contributors, by number of commits. */
  contributors: Contributor[];
  releases: Release[];
}

export type Remnant = 'white-dwarf' | 'neutron-star' | 'black-hole';

export type Phase =
  | 'nebula'
  | 'burning'
  | 'giant'
  | 'swelling'
  | 'shedding'
  | 'implosion'
  | 'supernova'
  | 'feeding'
  | 'remnant';

export type EventKind =
  'ignition' | 'supernova' | 'release' | 'nova' | 'flare' | 'crowd' | 'silence' | 'collapse';

export interface LifeEvent {
  kind: EventKind;
  week: number;
  /** Position on the playback timeline, in seconds. */
  at: number;
  /** 0 to 1: how violent the event is, which scales its light. */
  strength: number;
  title: string;
  text: string;
}
