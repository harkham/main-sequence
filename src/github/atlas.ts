import { BIRTH, BURN, type Life, stateAt } from '../core/life.ts';
import { stageName } from '../core/narrative.ts';

export interface AtlasEntry {
  repo: string;
  /** The name that people still type, if the repository has moved. */
  formerly?: string;
  /** What the star is now. */
  stage: string;
  mass: number;
  dead: boolean;
  /** Its path across the diagram while it burned: temperature and luminosity.
   * A star that became a black hole stops where it exploded. */
  track: [temperature: number, luminosity: number][];
}

const POINTS = 60;

export const slugOf = (repo: string) => repo.toLowerCase().replace('/', '__');

export const findEntry = (atlas: AtlasEntry[], repo: string) =>
  atlas.find((e) => [e.repo, e.formerly].some((name) => name && slugOf(name) === slugOf(repo)));

const round = (n: number) => Number(n.toPrecision(3));

export function atlasEntry(life: Life): AtlasEntry {
  const from = life.light?.lit ?? BIRTH;
  // Four seconds before the blast, it starts to swell.
  const burning = (life.collapse ? life.collapse.at - 4 : BIRTH + BURN) - from;
  const track = Array.from({ length: POINTS }, (_, i): [number, number] => {
    const state = stateAt(life, from + burning * (i / (POINTS - 1)));
    return [round(state.temperature), round(state.luminosity)];
  });
  return {
    repo: life.history.repo,
    stage: stageName(life, stateAt(life, life.duration)),
    mass: round(life.tracks.mass[life.endWeek] ?? 0),
    dead: life.dead,
    track,
  };
}
