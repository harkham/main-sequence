import { type FormEvent, useState } from 'react';
import { resolveRepo } from '../github/source.ts';
import { RepoInput } from './RepoInput.tsx';
import { useStore } from './store.ts';

export type Names = readonly [string, string];

interface Props {
  names: Names;
  onChange(names: Names): void;
  onPick?(names: Names): void;
}

/** The two repositories of a pair. Both can be changed. */
export function PairFields({ names: [first, second], onChange, onPick }: Props) {
  return (
    <>
      <RepoInput
        aria-label="First repository"
        value={first}
        exclude={second}
        onChange={(name) => onChange([name, second])}
        onPick={(name) => onPick?.([name, second])}
      />
      <span className="versus" aria-hidden="true">
        ×
      </span>
      <RepoInput
        aria-label="Second repository"
        value={second}
        exclude={first}
        onChange={(name) => onChange([first, name])}
        onPick={(name) => onPick?.([first, name])}
      />
    </>
  );
}

/** Finds both repositories, or says which one is not there. */
export async function resolvePair(names: Names, signal: AbortSignal): Promise<Names> {
  const [first, second] = await Promise.all([
    resolveRepo(names[0], signal),
    resolveRepo(names[1], signal),
  ]);
  if (!first || !second) {
    const lost = names[first ? 1 : 0].trim();
    throw new Error(
      `${lost ? `No repository found for “${lost}”.` : 'Choose two repositories.'} Try owner/name or a GitHub URL.`,
    );
  }
  if (first.toLowerCase() === second.toLowerCase())
    throw new Error('Choose two different repositories.');
  return [first, second];
}

/** The home page can open either film directly. */
export function Collider() {
  const [names, setNames] = useState<Names>(['react/react', 'sveltejs/svelte']);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useStore((s) => s.pending !== null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const encounter = submitter?.getAttribute('value') === 'duel' ? 'duel' : 'collision';
    if (busy || pending) return;
    setError('');
    setBusy(true);
    const { observe, dismissError } = useStore.getState();
    try {
      const [first, second] = await resolvePair(names, new AbortController().signal);
      setNames([first, second]);
      if (await observe(first, { compareWith: second, encounter })) return;
      // The search above would show it too, far from the field to correct.
      setError(useStore.getState().error ?? '');
      dismissError();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="collider" aria-label="Two stars in orbit" onSubmit={submit} noValidate>
      <i className="mini-binary" aria-hidden="true" />
      <p>
        <strong>Two stars in orbit</strong> Pick any two repositories.
      </p>
      <div className="duel">
        <PairFields names={names} onChange={setNames} />
        <button type="submit" value="collision" disabled={busy || pending}>
          Collide
        </button>
        <button type="submit" value="duel" disabled={busy || pending}>
          Duel
        </button>
      </div>
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
