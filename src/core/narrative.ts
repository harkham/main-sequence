import {
  dateOfWeek,
  formatCount,
  formatMass,
  formatMonth,
  formatRadius,
  formatTemperature,
  plural,
} from './format.ts';
import { BIRTH, BURN, isSparse, type Life, type StarState } from './life.ts';
import {
  BLACK_HOLE_MASS,
  commitsFromMass,
  FIRST_LIGHT,
  SUPERNOVA_MASS,
  starName,
} from './physics.ts';
import { sizeOf } from './scale.ts';
import type { Remnant } from './types.ts';

const REMNANT_NAME: Record<Remnant, string> = {
  'white-dwarf': 'White dwarf',
  'neutron-star': 'Pulsar',
  'black-hole': 'Dormant black hole',
};

export interface Caption {
  title: string;
  text: string;
}

/** How long an event stays on screen, in seconds of playback. */
const EVENT_HOLD = 2.6;

/** The last gas still circles the hole. */
const starving = (state: StarState) => state.accretion > 0.12;

export function stageName(life: Life, state: StarState): string {
  switch (state.phase) {
    case 'nebula':
      if (state.ignition > 0.15) return 'Protostar';
      return isSparse(life.light) ? 'Dust cloud' : 'Nebula';
    case 'swelling':
      return state.mass >= SUPERNOVA_MASS ? 'Red supergiant' : 'Red giant';
    case 'shedding':
      return 'Planetary nebula';
    case 'implosion':
      return 'Core collapse';
    case 'supernova':
      return 'Supernova';
    case 'feeding':
      return 'Black hole';
    case 'remnant':
      if (starving(state)) return 'Starving black hole';
      return REMNANT_NAME[life.fate];
    default:
      return starName(state.temperature, state.radius, state.mass);
  }
}

export function captionAt(life: Life, state: StarState): Caption {
  const title = stageName(life, state);
  const { phase, time } = state;

  if (phase === 'nebula') {
    return {
      title,
      text: nebulaText(life, state),
    };
  }
  const quiet = phase === 'burning' || phase === 'giant' || phase === 'swelling';
  if (
    quiet ||
    phase === 'feeding' ||
    (life.collapse && (phase === 'supernova' || phase === 'remnant'))
  ) {
    const event = life.events.findLast((e) => e.at <= time && time - e.at < EVENT_HOLD);
    if (event) return { title: event.title, text: event.text };
  }

  switch (phase) {
    case 'burning':
      return { title, text: burningText(state) };
    case 'giant':
      return {
        title,
        text: 'Commits have slowed to a trickle. The core starves while the outer layers swell.',
      };
    case 'swelling':
      return {
        title,
        text: life.collapse
          ? 'Commits keep coming, but the star is too heavy to last. The core is about to give way.'
          : 'No more commits, no more fuel. The outer layers swell and cool.',
      };
    case 'shedding':
      return {
        title,
        text: 'The outer layers drift away and uncover the core.',
      };
    case 'implosion':
      return { title, text: 'The core gives way in less than a second.' };
    case 'supernova':
      return {
        title,
        text: life.collapse
          ? `Past ${formatCount(commitsFromMass(BLACK_HOLE_MASS))} commits, nothing can hold the core up. The project goes on, and feeds what is left.`
          : `${plural(life.history.totalCommits, 'commit')} scattered across space. Other projects will be built from them.`,
      };
    case 'feeding':
      return { title, text: feedingText(state) };
    default:
      return {
        title,
        text: starving(state)
          ? 'The last of the gas circles the hole and falls in. The light is going out.'
          : remnantText(life),
      };
  }
}

const FILM_ENDINGS: Record<Remnant, string> = {
  'white-dwarf': 'Out of fuel, the star sheds its layers.',
  'neutron-star': 'Out of fuel, the core collapses.',
  'black-hole': 'Nothing feeds the black hole any more.',
};

/**
 * Why the star looks the way it does, for the film. A whole life goes by in a few
 * seconds there, so this says two things at most, short enough to be read in time.
 */
export function replayCaption(life: Life, state: StarState): string {
  const { history, collapse, tracks, endWeek } = life;
  if (!life.light) return nebulaText(life, state);
  const last = history.commits.findLastIndex((c) => c > 0);
  if (life.dead && (state.week >= last + 1 || state.time > BIRTH + BURN)) {
    const since = `no commit since ${formatMonth(dateOfWeek(history.startWeek, last))}`;
    return `${history.archived ? `Archived, with ${since}` : `N${since.slice(1)}`}. ${FILM_ENDINGS[life.fate]}`;
  }
  if (collapse && (state.phase === 'swelling' || state.implosion > 0 || state.remnant))
    return `Past ${formatCount(commitsFromMass(BLACK_HOLE_MASS))} commits, the core collapses under its own weight.`;
  const pace = tracks.vitality[endWeek] ?? 0;
  if (!life.dead && !collapse && pace > 0.62)
    return 'Commits keep coming. The core burns hot and steady.';
  if (life.dead || collapse || state.week < 0.4 * endWeek)
    return 'Each commit is fuel. The star grows and burns hotter.';
  return pace > 0.3
    ? 'Commits arrive less often than before. The star swells and cools.'
    : 'Commits have slowed to a trickle. The star swells and cools.';
}

/** The same for a star whose commits are unknown: all we have is the last push. */
export function portraitCaption(
  { archived, pushedAt }: { archived: boolean; pushedAt: number | null },
  now = Date.now(),
): string | null {
  if (archived) return 'Archived. Only the bare core of the star is left.';
  if (pushedAt === null) return null;
  return now - pushedAt > 365 * 86_400_000
    ? 'No new work for over a year. The star swells and cools.'
    : 'Recent work keeps the star burning.';
}

function nebulaText(life: Life, state: StarState): string {
  if (!isSparse(life.light) || !state.commits || state.commits >= FIRST_LIGHT)
    return 'Each commit adds matter. Gravity pulls it together.';
  return life.dead && !life.light
    ? `The commits stopped before the ${FIRST_LIGHT} it takes to light a star. The dust still drifts.`
    : `The dust is still too thin to shine. It takes ${FIRST_LIGHT} commits to light a star.`;
}

function burningText(state: StarState): string {
  if (state.formation < BIRTH + 1.5) return 'Small and dim, but burning.';
  if (state.vitality > 0.985) {
    return 'Commits arrive at their best pace ever. It burns at full power.';
  }
  // Above this pace the core has all the fuel it can use: see burn().
  if (state.vitality > 0.62) return 'Commits keep coming. The core burns hot and steady.';
  return 'Commits arrive less often than they used to. The star starts to swell and cool.';
}

function feedingText(state: StarState): string {
  if (state.vitality > 0.985) {
    return 'Commits pour in at their best pace ever. The gas blazes before it falls.';
  }
  if (state.vitality > 0.3) return 'Every commit falls in, and the hole gets bigger.';
  return 'Commits are rare now. The disc runs out of gas, and dims.';
}

function remnantText({ fate, history }: Life): string {
  switch (fate) {
    case 'white-dwarf':
      return `An ember the size of the Earth. It no longer burns, but ${plural(history.stars, 'star')} still point at it.`;
    case 'neutron-star':
      return 'All that code in a ball 24 km wide, sweeping the sky like a lighthouse.';
    case 'black-hole':
      return 'Nothing falls in, so nothing shines. Everything that depended on it still orbits.';
  }
}

export interface Reading {
  label: string;
  value: string;
  meaning: string;
}

/**
 * Each measurement of the star, next to the fact about the repository behind
 * it. Always four of them, so that the page does not jump between two acts.
 */
/** `lost` is how many planets the black hole has eaten on screen. */
export function readings(life: Life, state: StarState, lost = 0): Reading[] {
  const { history } = life;
  if (state.phase === 'nebula') {
    return [
      {
        label: 'Mass',
        value: state.commits ? formatMass(state.mass) : '–',
        meaning: 'gathering dust',
      },
      { label: 'Surface', value: '–', meaning: 'no surface yet' },
      {
        label: 'Radius',
        value: '–',
        meaning:
          isSparse(life.light) && state.commits < FIRST_LIGHT
            ? 'a cloud in suspension'
            : 'a cloud, still falling in',
      },
      { label: 'Planets', value: '–', meaning: 'no orbits yet' },
    ];
  }

  const people = history.contributors.filter((c) => c.firstWeek <= state.week).length;
  const planets = (meaning: string): Reading => ({
    label: 'Planets',
    value: String(people - lost),
    meaning,
  });
  if (state.remnant === 'black-hole') {
    const fed = state.phase !== 'remnant';
    return [
      { label: 'Mass', value: formatMass(state.mass), meaning: '' },
      { label: 'Surface', value: 'None', meaning: 'only an event horizon' },
      {
        label: 'Radius',
        value: formatRadius(state.radius),
        meaning: `could swallow ${sizeOf(state.radius).world.split(',')[0]}`,
      },
      planets(lost ? `${lost} swallowed` : fed ? 'at a safe distance' : 'left in the dark'),
    ];
  }
  if (state.remnant || state.phase === 'shedding') {
    return [
      {
        label: 'Mass',
        value: formatMass(state.mass),
        meaning: `out of ${formatMass(life.tracks.mass[life.endWeek] ?? 0)}`,
      },
      {
        label: 'Surface',
        value: formatTemperature(state.temperature),
        meaning: state.temperature > 0 ? 'cooling from now on' : 'only an event horizon',
      },
      {
        label: 'Radius',
        value: formatRadius(state.radius),
        meaning: 'no commits left to hold it up',
      },
      planets(life.fate === 'white-dwarf' ? 'left in the cold' : 'pushed away by the blast'),
    ];
  }

  return [
    {
      label: 'Mass',
      value: formatMass(state.mass),
      meaning: '',
    },
    {
      label: 'Surface',
      value: formatTemperature(state.temperature),
      meaning: `${Math.round(state.vitality * 100)}% of its best pace`,
    },
    {
      label: 'Radius',
      value: formatRadius(state.radius),
      meaning: state.phase === 'burning' ? 'held up by steady work' : 'swollen by lack of fuel',
    },
    planets(
      history.contributorCount > history.contributors.length
        ? `busiest of ${contributorTotal(history.contributorCount)}`
        : 'one for each contributor',
    ),
  ];
}

/** GitHub lists at most 100 or 500 contributors, depending on the repository. */
export const contributorTotal = (count: number) =>
  count === 100 || count >= 480
    ? `${formatCount(Math.round(count / 100) * 100)}+`
    : formatCount(count);

export function forecast(life: Life): string {
  if (!life.light) {
    const more = FIRST_LIGHT - Math.round(life.history.totalCommits);
    return `Not a star yet. It needs ${plural(more, 'more commit', 'more commits')} to light up.`;
  }
  const mass = life.tracks.mass[life.endWeek] ?? 0.1;
  const name = REMNANT_NAME[life.fate].toLowerCase();
  if (life.collapse) {
    const since = formatMonth(dateOfWeek(life.history.startWeek, life.collapse.week));
    return `A black hole since ${since}. It grows for as long as commits arrive. If they stopped, it would go dark.`;
  }
  if (mass >= SUPERNOVA_MASS) {
    const missing = Math.ceil(commitsFromMass(BLACK_HOLE_MASS) - life.history.totalCommits);
    return `If every commit stopped today, it would explode and leave a ${name}. It needs ${plural(missing, 'more commit', 'more commits')} to become a black hole.`;
  }
  const missing = Math.ceil(commitsFromMass(SUPERNOVA_MASS) - life.history.totalCommits);
  return `If every commit stopped today, it would fade into a ${name}. It needs ${plural(missing, 'more commit', 'more commits')} to earn a supernova.`;
}
