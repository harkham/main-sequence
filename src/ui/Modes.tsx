import type { CSSProperties, ReactNode } from 'react';
import { type Tool, useStore } from './store.ts';

/* Flat shapes, lit from the left like the planets of the panel. Only circles and paths:
   raster.ts paints them when a black hole swallows the page. */
const TOOLS: readonly { tool: Tool; hint: string; picture: ReactNode }[] = [
  {
    tool: 'Cinema',
    hint: 'Watch the whole life, full screen',
    picture: (
      <>
        <circle className="glow" cx="20" cy="20" r="19" />
        <circle className="lit" cx="20" cy="20" r="14.5" />
        <path className="night" d="M16 13.2v13.6L27 20z" />
      </>
    ),
  },
  {
    tool: 'Compare',
    hint: 'Put two stars in orbit for a collision or a duel',
    picture: (
      <>
        <path className="line" d="M3.5 26.5a18 7.5-22 1 0 33-13a18 7.5-22 1 0-33 13" />
        <circle className="lit" cx="11" cy="24.5" r="8.5" />
        <path className="shade" d="M14 16.6a8.5 8.5 0 0 1-3 16.4a10 10 0 0 0 3-16.4" />
        <circle className="blue" cx="30" cy="14" r="5.5" />
        <path className="shade" d="M32 8.9a5.5 5.5 0 0 1-2 10.6a7 7 0 0 0 2-10.6" />
      </>
    ),
  },
  {
    tool: 'Planets',
    hint: 'Visit the most active contributors',
    picture: (
      <>
        <path
          className="line"
          d="M8.5 21.5C3 25.5 1.5 28.5 3 30c3 3 14-1.5 23-8.500S39.5 8.5 37 7c-1.7-1-5.5 0-10 2.5"
        />
        <circle className="rose" cx="20" cy="19" r="11.5" />
        <path className="shade" d="M24 8.200a11.5 11.5 0 0 1-4 22.300a14 14 0 0 0 4-22.3" />
        <path className="ring" d="M3 30c3 3 14-1.5 23-8.500S39.5 8.5 37 7" />
      </>
    ),
  },
  {
    tool: 'Future',
    hint: 'Choose what happens to the star next',
    picture: (
      <>
        <circle className="glow" cx="25" cy="16" r="14.5" />
        <circle className="faint" cx="20.5" cy="20.5" r="9.5" />
        <circle className="lit" cx="16" cy="25" r="5" />
        <path className="line" d="M4 37L11 30M27 14L34.5 6.5M28.5 6h6.5v6.5" />
      </>
    ),
  },
  {
    tool: 'Behind the scenes',
    hint: 'Take the picture apart',
    picture: (
      <>
        <path className="lit" d="M20 5.500a14.5 14.5 0 0 0 0 29z" />
        <circle className="line" cx="20" cy="20" r="14.5" />
        <path
          className="line"
          d="M20 5.500v29M20 5.500c10 8 10 21 0 29M34.5 20H20M32.5 12.700H20M32.5 27.300H20"
        />
      </>
    ),
  },
  {
    tool: 'Story',
    hint: 'Save the story as a picture',
    picture: (
      <>
        <path className="line" d="M5 28L13 14L22 21L33 8M22 21L30 32" />
        <circle className="lit" cx="5" cy="28" r="2.8" />
        <circle className="blue" cx="13" cy="14" r="3.6" />
        <circle className="lit" cx="22" cy="21" r="4.8" />
        <circle className="rose" cx="33" cy="8" r="3.4" />
        <circle className="lit" cx="30" cy="32" r="2.5" />
      </>
    ),
  },
];

/** The ways to look at the star. On a wide screen they share an orbit, above it. */
export function Modes() {
  const open = useStore((s) => s.openStudio);
  return (
    <nav className="modes" aria-label="Studio">
      {/* Close to its real size: a stretched line would fall into a black hole as a ribbon. */}
      <svg className="path" viewBox="0 0 700 48" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 48Q350-48 700 48" />
      </svg>
      {TOOLS.map(({ tool, hint, picture }, index) => (
        <button
          type="button"
          key={tool}
          title={hint}
          style={{ '--from-top': (index - (TOOLS.length - 1) / 2) ** 2 } as CSSProperties}
          onClick={() => open(tool)}
        >
          <svg viewBox="0 0 40 40" aria-hidden="true">
            {picture}
          </svg>
          <span>{tool}</span>
        </button>
      ))}
    </nav>
  );
}
