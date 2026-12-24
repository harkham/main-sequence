import { Search } from './Search.tsx';
import { useStore } from './store.ts';

export function Intro() {
  const atlas = useStore((s) => s.atlas);
  const observe = useStore((s) => s.observe);
  return (
    <article className="intro">
      <h1>Your GitHub galaxy</h1>
      <p>Enter a username to see your galaxy form. Paste a repository URL to follow one star.</p>
      <Search autoFocus={window.matchMedia('(pointer: fine)').matches} />
      <div className="features">
        <button type="button" onClick={() => void observe('torvalds/linux')}>
          <i className="mini-hole" aria-hidden="true" />
          <strong>Linux</strong>Watch a black hole eat this website.
        </button>
        <button type="button" onClick={() => void observe('atom/atom')}>
          <i className="mini-nova" aria-hidden="true" />
          <strong>Atom</strong>Witness the death of a star.
        </button>
        <button
          type="button"
          onClick={() => void observe('react/react', { compareWith: 'sveltejs/svelte' })}
        >
          <i className="mini-binary" aria-hidden="true" />
          <strong>React × Svelte</strong>Send two stars on a collision course.
        </button>
      </div>
      {atlas.length > 0 && (
        <nav aria-label="Famous stars">
          <ul>
            {atlas.map(({ repo, stage }) => (
              <li key={repo}>
                <button type="button" onClick={() => void observe(repo)} title={stage}>
                  {repo.split('/')[1]}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </article>
  );
}
