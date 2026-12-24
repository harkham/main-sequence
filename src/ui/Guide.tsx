import { useRef } from 'react';
import { formatCount } from '../core/format.ts';
import { BLACK_HOLE_MASS, commitsFromMass, SUPERNOVA_MASS } from '../core/physics.ts';
import { MOST } from '../core/stargazers.ts';
import { AUTHOR, SOURCE } from '../version.ts';

const commits = (mass: number) => Math.round(commitsFromMass(mass)).toLocaleString('en-US');

const READING = [
  ['All the commits', 'Its mass. A hundred commits weigh as much as our Sun.'],
  [
    'The pace of commits',
    'Its fuel. At the best pace of the project, the star is hot and compact. When commits slow down, it cools and swells into a red giant.',
  ],
  ['The nine busiest people', 'Its planets, in order of arrival.'],
  ['30% of the code deleted in a week', 'A nova, a sudden flash.'],
  ['The main language', 'The colour of the cloud it is born in.'],
  [
    'Each GitHub star',
    'A golden point of light in orbit: six stars, six lights. Past a hundred, they start to glow as one. They never change the mass.',
  ],
] as const;

const ENDINGS = [
  [`Under ${commits(SUPERNOVA_MASS)}`, 'White dwarf', 'request/request'],
  [
    `${commits(SUPERNOVA_MASS)} to ${commits(BLACK_HOLE_MASS)}`,
    'Supernova, then a pulsar',
    'atom/atom',
  ],
] as const;

/** The rules of this universe, for people who will never open the README. */
export function Guide() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="open-guide" onClick={() => dialog.current?.showModal()}>
        How it works
      </button>
      <dialog className="guide" ref={dialog} aria-labelledby="guide">
        <header>
          <h2 id="guide">How it works</h2>
          <button type="button" className="quiet" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </header>
        <p>
          Every public GitHub repository is a star, and its commits are the fuel. The site reads the
          real history of the project, week by week, and replays it as the life of a star.
        </p>

        <h3>What you are looking at</h3>
        <dl>
          {READING.map(([cause, effect]) => (
            <div key={cause}>
              <dt>{cause}</dt>
              <dd>{effect}</dd>
            </div>
          ))}
        </dl>

        <h3>Explore the system</h3>
        <p>
          The gold number is how many GitHub stars the repository had when its data was fetched.
          Past {formatCount(MOST)}, each light stands for several. Bright trails represent incoming
          commits. Their timing is reconstructed from weekly totals, with busy weeks grouped into
          streams. A major release sends out a wave. Select a planet to visit its contributor, or
          choose one in Studio.
        </p>
        <p>
          Compare runs two histories side by side, aligned at birth and at the final frame.
          Collisions and future activity are fictional. Studio also lets you film the star, inspect
          the shaders and save an illustrated summary.
        </p>
        <h3>How a star dies</h3>
        <p>
          A star dies when its repository is archived, or after a year without a commit. What
          remains depends on its mass, so on its number of commits.
        </p>
        <dl>
          {ENDINGS.map(([range, ending, repo]) => (
            <div key={repo}>
              <dt>{range} commits</dt>
              <dd>
                {ending}. <a href={`?repo=${repo}`}>See {repo.split('/')[1]}</a>
              </dd>
            </div>
          ))}
        </dl>
        <p>
          Press <strong>Stop all commits</strong> beside any living star to see its ending.
        </p>

        <h3>Black holes</h3>
        <p>
          The biggest projects do not wait for the end. At {commits(BLACK_HOLE_MASS)} commits a star
          is too heavy to hold itself up: it explodes while people still work on it, and becomes a
          black hole. Every new commit falls in and makes it grow, with no limit. The biggest ones
          even swallow this page while you watch.{' '}
          <a href="?repo=torvalds/linux">See how big Linux is</a>
        </p>
        <p>
          The gas around it shines with the pace of the project. If commits stop, the light goes out
          and only a dark hole remains.{' '}
          <a href="?repo=torvalds/linux&stop">See Linux without commits</a>
        </p>

        <h3>The bar under the star</h3>
        <p>
          It is the whole life of the project, with one line for each week. Drag it to travel in
          time. Playback speeds up when nothing changes, and slows down before the next event.
        </p>

        <h3>What is real</h3>
        <p>
          The rule that turns commits into mass is invented. From there, temperature, size, colour
          and brightness follow simplified laws of real stars, and the light around a black hole
          follows curved space.
        </p>

        <h3>Where the data comes from</h3>
        <p>
          Your browser asks GitHub directly, for public repositories only. GitHub allows about 60
          requests an hour for each connection, so you may have to wait after exploring a lot. The
          famous stars on the home page are recorded and always work.
        </p>

        <h3>Who made this</h3>
        <p>
          <a href={AUTHOR.url}>{AUTHOR.name}</a>.
          {SOURCE && (
            <>
              {' '}
              The code is open: <a href={SOURCE}>read the source code</a>, and give it a star on
              GitHub if you like it.
            </>
          )}
        </p>
      </dialog>
    </>
  );
}
