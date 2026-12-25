import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { formatCount, plural } from '../core/format.ts';
import { type Directory, encodePath, type Galaxy, joinPath } from '../github/explore.ts';
import { anticipate } from '../github/source.ts';
import { GalaxyDisc } from './GalaxyDisc.tsx';
import { GitHubStars } from './GitHubStars.tsx';
import { anchor } from './labels.ts';
import { type Body, colourOf, drawMap, mapLabels, mapLayout, NAMED, nameBeside } from './skyMap.ts';
import { useStore } from './store.ts';
import './explorer.css';

type Exploration = Directory | Galaxy;

function bytes(n: number) {
  const scale = Math.min(3, Math.floor(Math.log(Math.max(1, n)) / Math.log(1024)));
  return `${Number((n / 1024 ** scale).toFixed(1))} ${['B', 'KB', 'MB', 'GB'][scale]}`;
}

function summary(body: Body, shallow: boolean) {
  if (body.kind === 'repo')
    return `${body.language ?? 'No language'} · ${plural(body.stars, 'GitHub star')}`;
  if (body.kind === 'submodule') return 'Submodule';
  if (body.kind === 'folder')
    return shallow ? 'Folder' : `${plural(body.files, 'file')} · ${bytes(body.size)}`;
  return bytes(body.size);
}

function Heading({ view }: { view: Exploration }) {
  const observe = useStore((s) => s.observe);
  const { target } = view;
  const totals = useMemo(() => {
    if (view.mode !== 'map' || view.shallow) return null;
    const files = view.items.reduce((sum, item) => sum + item.files, 0);
    const size = view.items.reduce((sum, item) => sum + item.size, 0);
    return `${plural(files, 'file')} · ${bytes(size)}`;
  }, [view]);
  if (view.mode === 'galaxy')
    return (
      <header>
        <p className="eyebrow">{view.recorded ? `Demo · ${view.recorded}` : 'Galaxy'}</p>
        <h1>@{target}</h1>
        <p>
          {plural(view.items.length, 'public repository', 'public repositories')}
          {view.next ? ' loaded' : ''} · <a href={`https://github.com/${target}`}>GitHub ↗</a>
        </p>
        {view.warning && <p className="key">{view.warning}</p>}
        <button
          type="button"
          className="quiet play-profile"
          onClick={() => void observe(target, { mode: 'profile', recorded: !!view.recorded })}
        >
          ▶ Play account story
        </button>
      </header>
    );
  const [owner = '', repo] = target.split('/');
  const parts = view.path ? view.path.split('/') : [];
  return (
    <header>
      <p className="eyebrow">Code map</p>
      <h1>{repo}</h1>
      <div className="map-actions">
        <button type="button" onClick={() => void observe(target)}>
          Observe star
        </button>
        <button type="button" onClick={() => void observe(owner, { mode: 'galaxy' })}>
          @{owner}’s galaxy
        </button>
      </div>
      <nav className="crumbs" aria-label="Folder path">
        {['Root', ...parts].map((name, i) => {
          const path = parts.slice(0, i).join('/');
          return i === parts.length ? (
            <span key={path} aria-current="page">
              {name}
            </span>
          ) : (
            <button
              type="button"
              key={path}
              aria-label={name}
              onClick={() => void observe(target, { mode: 'map', path })}
            >
              {name}
            </button>
          );
        })}
        {totals && <small>{totals}</small>}
      </nav>
    </header>
  );
}

type Destination = 'repo' | 'map';
const destinations = { repo: 'Commit history', map: 'Code map' } as const;

// Reopen the last repository in context, for as long as its account is cached.
const visits = new WeakMap<
  Galaxy,
  { query: string; selection: string; destination: Destination }
>();

export function Explorer({ view }: { view: Exploration }) {
  const visit = view.mode === 'galaxy' ? visits.get(view) : undefined;
  const [query, setQuery] = useState(visit?.query ?? '');
  const [selection, setSelection] = useState(() => {
    const flight = useStore.getState().flight;
    if (flight?.returning && view.mode === 'galaxy') return flight.repo.split('/')[1] ?? '';
    return visit?.selection ?? '';
  });
  const [destination, setDestination] = useState<Destination>(visit?.destination ?? 'repo');
  const observe = useStore((s) => s.observe);
  const galaxy = view.mode === 'galaxy';
  const shallow = !galaxy && view.shallow;
  const limit = galaxy ? 1000 : 24;
  const filter = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      filter ? view.items.filter((item) => item.name.toLowerCase().includes(filter)) : view.items,
    [filter, view],
  );
  // More repositories may arrive ahead of the selected one in star order.
  const index = selection
    ? Math.max(
        0,
        filtered.findIndex((item) => item.name === selection),
      )
    : 0;
  const page = Math.floor(index / limit);
  const selected = index % limit;
  const start = page * limit;
  const items = useMemo(() => filtered.slice(start, start + limit), [filtered, start, limit]);
  const active = items[selected];
  const idle = useStore((s) => !s.pending && !s.flight && !s.atlasOpen);
  useEffect(() => {
    if (
      !idle ||
      (view.mode === 'galaxy' && view.recorded) ||
      !selection ||
      active?.kind !== 'repo' ||
      destination !== 'repo'
    )
      return;
    const controller = new AbortController();
    const timer = setTimeout(() => void anticipate([active.repo], controller.signal), 550);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [active, destination, selection, idle, view]);
  const chart = useRef<HTMLElement>(null);
  const select = (i: number) => setSelection(items[i]?.name ?? '');
  const list = useRef<HTMLUListElement>(null);
  /** Scrolls the list alone, never the page. */
  const reveal = (row?: Element | null) => {
    if (!list.current || !row) return;
    const box = list.current.getBoundingClientRect();
    const { top, bottom } = row.getBoundingClientRect();
    if (top < box.top) list.current.scrollTop += top - box.top;
    else if (bottom > box.bottom) list.current.scrollTop += bottom - box.bottom;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, for a visitor who comes back
  useEffect(() => reveal(list.current?.querySelector('[data-active="true"]')), []);
  const activate = (i: number, fromList = false) => {
    const item = items[i];
    select(i);
    if (view.mode === 'galaxy' && item?.kind === 'repo') {
      if (fromList) chart.current?.querySelector('.sky')?.scrollIntoView({ block: 'nearest' });
      visits.set(view, { query, selection: item.name, destination });
      void observe(item.repo, { mode: destination, recorded: !!view.recorded }).then((opened) => {
        // A phone can be scrolled well past both the header and its error message.
        if (opened || useStore.getState().error) window.scrollTo(0, 0);
      });
      return;
    }
    if (!fromList) return;
    chart.current?.scrollIntoView({ block: 'nearest' });
  };
  const jump = (n: number) => setSelection(filtered[n * limit]?.name ?? '');
  return (
    <article className="explorer">
      <Heading view={view} />
      <section
        ref={chart}
        className="chart"
        aria-label={galaxy ? 'Repository galaxy' : 'Folder orbits'}
      >
        {active ? (
          <>
            {galaxy ? (
              <fieldset className="destination">
                <legend className="sr-only">Open a repository in</legend>
                <span>Open stars in</span>
                {(['repo', 'map'] as const).map((mode) => (
                  <label key={mode}>
                    <input
                      type="radio"
                      name="destination"
                      value={mode}
                      checked={mode === destination}
                      onChange={() => setDestination(mode)}
                      className="sr-only"
                    />
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
                      {mode === 'repo' ? (
                        <path fill="currentColor" d="M4 2L14 8L4 14Z" />
                      ) : (
                        <g fill="none" stroke="currentColor" strokeWidth="1.5">
                          <path d="M8 5V8H3V11M8 8H13V11" />
                          <circle cx="8" cy="3" r="2" />
                          <circle cx="3" cy="13" r="2" />
                          <circle cx="13" cy="13" r="2" />
                        </g>
                      )}
                    </svg>
                    {destinations[mode]}
                  </label>
                ))}
              </fieldset>
            ) : (
              <p className="legend">
                {shallow
                  ? 'Open a folder to measure its files.'
                  : 'Folders are planets, files are moons. Larger bodies hold more bytes.'}
              </p>
            )}
            <Sky
              items={items}
              selected={selected}
              select={(i) => {
                select(i);
                reveal(list.current?.children[i]);
              }}
              activate={activate}
              destination={destination}
              owner={galaxy ? view.target : undefined}
            />
            <Details view={view} item={active} />
          </>
        ) : (
          <p className="no-match">No matches for “{query}”.</p>
        )}
      </section>
      <section className="catalogue" aria-label={galaxy ? 'Repositories' : 'Folder contents'}>
        <input
          type="search"
          value={query}
          aria-label={galaxy ? 'Filter repositories' : 'Filter this folder'}
          placeholder={galaxy ? 'Filter repositories' : 'Filter this folder'}
          onChange={(e) => {
            setQuery(e.currentTarget.value);
            setSelection('');
          }}
        />
        <ul key={page} ref={list}>
          {items.map((item, i) => (
            <li key={item.name}>
              <button
                type="button"
                aria-pressed={galaxy ? undefined : i === selected}
                data-active={i === selected}
                onPointerEnter={galaxy ? () => select(i) : undefined}
                onFocus={galaxy ? () => select(i) : undefined}
                onClick={() => activate(i, true)}
                title={item.name}
              >
                <span className={`dot ${item.kind}`} style={{ color: colourOf(item) }} />
                <span>
                  {item.name}
                  {item.kind === 'folder' && '/'}
                </span>
                <small>
                  {item.kind === 'repo' ? (
                    <GitHubStars count={item.stars} />
                  ) : item.kind === 'folder' && !shallow ? (
                    plural(item.files, 'file')
                  ) : (
                    summary(item, shallow)
                  )}
                </small>
                {galaxy && <span className="sr-only"> · {destinations[destination]}</span>}
              </button>
            </li>
          ))}
        </ul>
        {galaxy && (
          <p className="key">
            Colour shows the main language. Larger stars have more GitHub stars.
          </p>
        )}
        {filtered.length > limit && (
          <div className="pages">
            <button type="button" disabled={!page} onClick={() => jump(page - 1)}>
              Previous
            </button>
            <span>
              {start + 1}–{start + items.length} of {formatCount(filtered.length)}
            </span>
            <button
              type="button"
              disabled={start + limit >= filtered.length}
              onClick={() => jump(page + 1)}
            >
              Next
            </button>
          </div>
        )}
        {galaxy && view.next && (
          <button
            className="quiet"
            type="button"
            onClick={() => void observe(view.target, { mode: 'galaxy', more: true })}
          >
            Load more repositories
          </button>
        )}
      </section>
    </article>
  );
}

function Details({ view, item }: { view: Exploration; item: Body }) {
  const observe = useStore((s) => s.observe);
  const { target } = view;
  const path = joinPath(view.mode === 'map' ? view.path : '', item.name);
  const file = encodePath(item.kind === 'submodule' && view.mode === 'map' ? view.path : path);
  const url =
    item.kind === 'repo'
      ? item.repo
      : `${target}/${item.kind === 'file' ? 'blob' : 'tree'}/HEAD/${file}`;
  return (
    <div className="details">
      <div aria-live="polite">
        <h2>{item.name}</h2>
        <p>
          {summary(item, view.mode === 'map' && view.shallow)}
          {item.kind === 'repo' && (
            <>
              {item.fork && ' · Fork'}
              {item.archived && ' · Archived'}
            </>
          )}
        </p>
        {item.kind === 'repo' && item.description && (
          <p className="description">{item.description}</p>
        )}
      </div>
      <div className="map-actions">
        {item.kind === 'folder' && (
          <button
            type="button"
            className="quiet"
            onClick={() => void observe(target, { mode: 'map', path })}
          >
            Open folder
          </button>
        )}
        <a href={`https://github.com/${url}`} target="_blank" rel="noreferrer">
          GitHub ↗
        </a>
      </div>
    </div>
  );
}

function Sky({
  items,
  selected,
  select,
  activate,
  destination,
  owner,
}: {
  owner?: string;
  destination: Destination;
  activate: (i: number) => void;
  items: Body[];
  selected: number;
  select: (i: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [{ width, height }, resize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      resize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const galaxy = items[0]?.kind === 'repo';
  const layout = useMemo(() => mapLayout(items, width, height), [items, width, height]);
  useEffect(() => {
    if (canvas.current && width) drawMap(canvas.current, layout, galaxy, width, height);
  }, [layout, galaxy, width, height]);
  // The names of a galaxy stay where they are when another star is pointed at.
  const focus = galaxy ? 0 : selected;
  const names = useMemo(
    () => mapLabels(layout.bodies, focus, width, height, galaxy),
    [layout, focus, width, height, galaxy],
  );
  const labels = useMemo(
    () => nameBeside(names, layout.bodies, selected, width, height),
    [names, layout, selected, width, height],
  );
  return (
    <div
      className="sky"
      onPointerMove={
        galaxy
          ? (event) => {
              if (event.pointerType !== 'mouse') return;
              const sky = event.currentTarget;
              const { left, top } = sky.getBoundingClientRect();
              // Move only the dust plane. Targets and their labels stay under the pointer.
              sky.style.setProperty('--shift-x', `${(event.clientX - left - width / 2) * 0.045}px`);
              sky.style.setProperty('--shift-y', `${(event.clientY - top - height / 2) * 0.05}px`);
            }
          : undefined
      }
      onPointerLeave={
        galaxy
          ? ({ currentTarget }) => {
              currentTarget.style.removeProperty('--shift-x');
              currentTarget.style.removeProperty('--shift-y');
            }
          : undefined
      }
    >
      <canvas ref={canvas} />
      {owner && width > 0 && <GalaxyDisc owner={owner} rx={layout.rx} ry={layout.ry} />}
      <svg width={width} height={height} aria-hidden="true">
        {layout.bodies.map(({ x, y, radius, orbit }, i) => {
          const label = labels.get(i);
          if (!label) return null;
          const end = anchor(label);
          const length = Math.hypot(end.x - x, end.y - y);
          const a = (radius + 5) / length;
          return (
            <g key={items[i]?.name} data-active={i === selected}>
              {!galaxy && i === selected && (
                <ellipse
                  cx={width / 2}
                  cy={height / 2}
                  rx={orbit * layout.rx}
                  ry={orbit * layout.ry}
                />
              )}
              {a < 1 && (
                <line x1={x + (end.x - x) * a} y1={y + (end.y - y) * a} x2={end.x} y2={end.y} />
              )}
            </g>
          );
        })}
      </svg>
      {width > 0 &&
        layout.bodies.map(({ x, y, radius }, i) => {
          const body = items[i];
          if (!body) return null;
          const label = labels.get(i);
          const angle = Math.atan2(y - height / 2, x - width / 2);
          const faint = galaxy && i >= NAMED;
          return (
            <button
              type="button"
              key={body.name}
              className={`body ${body.kind}${faint ? ' faint' : ''}`}
              // The list beside the map opens the same repositories.
              tabIndex={faint ? -1 : undefined}
              data-repo={body.kind === 'repo' ? body.repo : undefined}
              aria-label={
                galaxy ? `Open ${body.name} · ${destinations[destination]}` : `Select ${body.name}`
              }
              data-active={selected === i}
              aria-pressed={galaxy ? undefined : selected === i}
              title={body.name}
              onPointerEnter={galaxy ? () => select(i) : undefined}
              onFocus={galaxy ? () => select(i) : undefined}
              onClick={() => activate(i)}
              style={
                {
                  left: x,
                  top: y,
                  '--radius': `${radius}px`,
                  '--tint': colourOf(body),
                  '--angle': `${angle}rad`,
                } as CSSProperties
              }
            >
              {galaxy && (!faint || selected === i) && (
                <i aria-hidden="true" style={{ animationDelay: `${-i * 1.73}s` }} />
              )}
              {label && (
                <span
                  style={{
                    left: `calc(50% + ${label.x - x}px)`,
                    top: `calc(50% + ${label.y - y}px)`,
                    width: label.width,
                    textAlign: label.side === 'right' ? 'left' : 'right',
                  }}
                >
                  {body.name}
                </span>
              )}
            </button>
          );
        })}
    </div>
  );
}
