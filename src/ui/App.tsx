import { useEffect } from 'react';
import { toCss } from '../core/physics.ts';
import { starlight } from '../core/spectrum.ts';
import { joinPath } from '../github/explore.ts';
import { COMMIT, SOURCE, VERSION } from '../version.ts';
import { Atlas } from './Atlas.tsx';
import { Explorer } from './Explorer.tsx';
import { Guide } from './Guide.tsx';
import { HoleSize } from './HoleSize.tsx';
import { Intro } from './Intro.tsx';
import { Panel, ShareButtons } from './Panel.tsx';
import { ProfileStory } from './ProfileStory.tsx';
import { Loading, Search } from './Search.tsx';
import { Stage } from './Stage.tsx';
import { useStore } from './store.ts';
import { Timeline } from './Timeline.tsx';
import { Voyage } from './Voyage.tsx';

export function App() {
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

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const { atlasOpen, intro, toggle, exploration, pending, flight } = useStore.getState();
      if (event.key !== ' ' || atlasOpen || intro || exploration || pending || flight) return;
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
    </div>
  );
}

/** Which build this is, and where it comes from. */
function Colophon() {
  const build = `Version ${VERSION}${COMMIT && ` (${COMMIT})`}`;
  return (
    <footer className="colophon">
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
