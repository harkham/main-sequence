import { useEffect } from 'react';
import { toCss } from '../core/physics.ts';
import { starlight } from '../core/spectrum.ts';
import { COMMIT, SOURCE, VERSION } from '../version.ts';
import { Atlas } from './Atlas.tsx';
import { Intro } from './Intro.tsx';
import { Panel, ShareButtons } from './Panel.tsx';
import { Search } from './Search.tsx';
import { Stage } from './Stage.tsx';
import { useStore } from './store.ts';
import { Timeline } from './Timeline.tsx';

export function App() {
  const intro = useStore((s) => s.intro);
  const drawing = useStore((s) => s.drawing);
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
    document.title =
      !intro && repo ? `${repo} – Main Sequence` : 'Main Sequence – Every repository is a star';
  }, [intro, repo]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const { atlasOpen, intro, toggle } = useStore.getState();
      if (event.key !== ' ' || atlasOpen || intro) return;
      if (target.closest('input, button, a')) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app" data-view={intro ? 'intro' : 'star'}>
      <Stage />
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
          <button type="button" onClick={() => setAtlasOpen(true)}>
            Atlas
          </button>
        </nav>
      </header>
      <main>
        {intro ? <Intro /> : <Panel />}
        {drawing !== 'ok' && (
          <p className="notice" role="alert">
            {drawing === 'unsupported'
              ? 'This browser cannot draw the star, because WebGL 2 is turned off. The timeline and the readings still work.'
              : 'The star could not be loaded. Check your connection, then reload the page.'}
          </p>
        )}
      </main>
      {intro ? <Colophon /> : <Timeline />}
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
