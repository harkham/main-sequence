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
