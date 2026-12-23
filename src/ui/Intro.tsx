import { demo } from '../github/demo.ts';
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
      <nav aria-label="Examples">
        <ul>
          <li>
            <button
              type="button"
              className="example-profile"
              onClick={() => void observe(demo.target, { mode: 'profile', recorded: true })}
            >
              ▶ @{demo.target}
            </button>
          </li>
          {atlas
            .filter(({ repo }) => repo === 'torvalds/linux' || repo === 'atom/atom')
            .map(({ repo, stage }) => (
              <li key={repo}>
                <button type="button" onClick={() => void observe(repo)} title={stage}>
                  {repo}
                </button>
              </li>
            ))}
        </ul>
      </nav>
    </article>
  );
}
