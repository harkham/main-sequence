import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { parseOwner } from '../github/explore.ts';
import { type Pending, useStore } from './store.ts';

export function Search({ autoFocus = false }: { autoFocus?: boolean }) {
  const observe = useStore((s) => s.observe);
  const pending = useStore((s) => s.pending);
  const error = useStore((s) => s.error);
  const dismissError = useStore((s) => s.dismissError);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const value = input.current?.value ?? '';
    void observe(value, { mode: parseOwner(value) ? 'profile' : 'repo' }).then((success) => {
      if (!input.current || input.current.value !== value) return;
      if (success) input.current.value = '';
      else if (!useStore.getState().pending) input.current.focus();
    });
  };

  return (
    <form className="search" onSubmit={submit} noValidate>
      <div className="field" aria-busy={!!pending}>
        <label className="sr-only" htmlFor={id}>
          GitHub username or repository
        </label>
        <input
          id={id}
          ref={input}
          name="github"
          placeholder="Username or repo URL"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          // Only on the introduction, where searching is the point of the page.
          // biome-ignore lint/a11y/noAutofocus: see above
          autoFocus={autoFocus}
          aria-invalid={error !== null}
          aria-describedby={`${id}-status`}
          onChange={() => error && dismissError()}
        />
        <button type="submit" disabled={pending !== null}>
          {pending ? 'Loading…' : 'Explore'}
        </button>
      </div>
      <p className="status" id={`${id}-status`} role="status">
        {error}
      </p>
    </form>
  );
}

/** Cached stars usually arrive before the first frame of the animation. */
export function Loading() {
  const pending = useStore((s) => s.pending);
  const cancel = useStore((s) => s.cancel);
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = pending !== null;

  useEffect(() => {
    if (!busy) return;
    const element = dialog.current;
    const timer = setTimeout(() => element?.showModal(), 160);
    return () => {
      clearTimeout(timer);
      element?.close();
    };
  }, [busy]);

  return (
    <dialog className="loading" ref={dialog} onCancel={cancel} aria-labelledby="loading-title">
      <div className="orbit" aria-hidden="true" />
      <h2 id="loading-title">Loading {pending?.target}</h2>
      <p role="status">{pending && <Progress key={pending.retryAt} pending={pending} />}</p>
      <button type="button" className="quiet" onClick={cancel}>
        Cancel
      </button>
    </dialog>
  );
}

export function Progress({ pending }: { pending: Pending }) {
  const { mode, retryAt, reading } = pending;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!retryAt) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [retryAt]);
  if (mode === 'profile' && pending.loaded)
    return <>Found {pending.loaded} public repositories. Loading more…</>;
  if (mode === 'galaxy' || mode === 'profile') return 'Finding public repositories on GitHub…';
  if (mode === 'map') return 'Mapping folders and files…';
  if (!reading) return 'Looking up the repository…';
  if (!retryAt) return 'Reading commits and contributors…';
  const seconds = Math.ceil((retryAt - now) / 1000);
  return (
    <>
      GitHub is counting commits.
      <br />
      {seconds > 0 ? (
        <>
          Retrying in <span aria-hidden="true">{seconds}s</span>
          <span className="sr-only">a few seconds</span>…
        </>
      ) : (
        'Checking again…'
      )}
    </>
  );
}
