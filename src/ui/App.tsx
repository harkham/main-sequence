import { lazy, Suspense, useEffect } from 'react';
import { toCss } from '../core/physics.ts';
import { starlight } from '../core/spectrum.ts';
import { joinPath } from '../github/explore.ts';
import { AUTHOR, COMMIT, SOURCE, VERSION } from '../version.ts';
import { Atlas } from './Atlas.tsx';
import { Explorer } from './Explorer.tsx';
import { Guide } from './Guide.tsx';
import { HoleSize } from './HoleSize.tsx';
import { Intro } from './Intro.tsx';
import { Panel, ShareButtons } from './Panel.tsx';
import { ProfileStory } from './ProfileStory.tsx';
import { Loading, Search } from './Search.tsx';
import { SoundButton } from './SoundButton.tsx';
import { Stage } from './Stage.tsx';
import { canPlay, useSound } from './sound.ts';
import { useStore } from './store.ts';
import { Timeline } from './Timeline.tsx';
import { Voyage } from './Voyage.tsx';

const StudioPanel = lazy(() => import('./Studio.tsx'));
export function App() {
  const studio = useStore((s) => s.studio);
  const intro = useStore((s) => s.intro);
  const exploration = useStore((s) => s.exploration);
  const flight = useStore((s) => s.flight);
  const drawing = useStore((s) => s.drawing);
  const swallowed = useStore((s) => s.swallowed);
  const release = useStore((s) => s.release);
  const showIntro = useStore((s) => s.showIntro);
  const setAtlasOpen = useStore((s) => s.setAtlasOpen);
  const repo = useStore((s) => s.life?.history.repo);

  useEffect(() => {
    void useStore.getState().start();
  }, []);

  // The star lights the interface: accents take the colour of its surface.
  useEffect(() => {
    return useStore.subscribe(({ star }, previous) => {
      if (!star || star === previous.star) return;
      document.documentElement.style.setProperty('--starlight', toCss(starlight(star)));
    });
  }, []);

  useEffect(() => {
    const title = exploration
      ? `${exploration.target} · ${exploration.mode === 'map' ? 'Code map' : exploration.mode === 'profile' ? 'Account story' : 'Galaxy'}`
      : repo;
    document.title =
      !intro && title ? `${title} – Main Sequence` : 'Main Sequence – Every repository is a star';
  }, [intro, repo, exploration]);

  // The same key as on every video site.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'm' || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as HTMLElement).closest('input:not([type="range"]), select')) return;
      if (canPlay) useSound.getState().toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const { atlasOpen, intro, toggle, exploration, pending, flight } = useStore.getState();
      if (
        useStore.getState().studio ||
        event.key !== ' ' ||
        atlasOpen ||
        intro ||
        exploration ||
        pending ||
        flight
      )
        return;
      if (target.closest('input, button, a, dialog')) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div
      className="app"
      data-tool={studio?.tool}
      data-swallowed={swallowed}
      data-view={exploration?.mode ?? (intro ? 'intro' : 'star')}
    >
      {repo && <Stage />}
      <header className="masthead">
        <button
          type="button"
          className="wordmark"
          onClick={showIntro}
          aria-label="Main Sequence, home"
        >
          Main Sequence
        </button>
        {!intro && <Search />}
        <nav>
          {!intro && <ShareButtons />}
          <Guide />
          <button type="button" onClick={() => setAtlasOpen(true)}>
            Atlas
          </button>
        </nav>
        <SoundButton />
        {SOURCE && <StarLink />}
      </header>
      <main>
        {exploration?.mode === 'profile' ? (
          <ProfileStory key={exploration.target} view={exploration} />
        ) : exploration ? (
          <Explorer
            key={
              exploration.mode === 'map'
                ? joinPath(exploration.target, exploration.path)
                : exploration.target
            }
            view={exploration}
          />
        ) : intro ? (
          <Intro />
        ) : (
          <Panel />
        )}
        {!exploration && drawing !== 'ok' && (
          <p className="notice" role="alert">
            {drawing === 'unsupported'
              ? 'This browser cannot draw the star, because WebGL 2 is turned off. The timeline and the readings still work.'
              : 'The star could not be loaded. Check your connection, then reload the page.'}
          </p>
        )}
      </main>
      {!exploration && (intro ? <Colophon /> : <Timeline />)}
      {!exploration && !intro && <HoleSize />}
      {swallowed !== 'none' && (
        <button type="button" className="quiet release" onClick={release}>
          Bring the page back
        </button>
      )}
      {flight ? <Voyage flight={flight} /> : <Loading />}
      <Atlas />
      {studio && (
        <Suspense
          fallback={
            <button
              className="quiet release"
              type="button"
              onClick={() => useStore.getState().openStudio(null)}
            >
              Cancel studio
            </button>
          }
        >
          <StudioPanel studio={studio} />
        </Suspense>
      )}
    </div>
  );
}

/** The mark of GitHub, from its own set of icons. */
const GITHUB_MARK =
  'M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z';

/** A site cannot give a star for its visitors. The repository is one click away from it. */
function StarLink() {
  return (
    <a className="star-link" href={SOURCE}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d={GITHUB_MARK} />
      </svg>
      <span>Star on GitHub</span>
    </a>
  );
}

/** Who made this, which build it is, and where it comes from. */
function Colophon() {
  const build = `Version ${VERSION}${COMMIT && ` (${COMMIT})`}`;
  return (
    <footer className="colophon">
      <a href={AUTHOR.url}>Made by {AUTHOR.name}</a>
      {SOURCE ? (
        <>
          <a href={SOURCE}>Source code</a>
          <a href={`${SOURCE}/releases`}>{build}</a>
        </>
      ) : (
        <span>{build}</span>
      )}
    </footer>
  );
}
