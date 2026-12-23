import { type FormEvent, useId, useRef } from 'react';
import { useStore } from './store.ts';

export function Search({ autoFocus = false }: { autoFocus?: boolean }) {
  const observe = useStore((s) => s.observe);
  const pending = useStore((s) => s.pending);
  const error = useStore((s) => s.error);
  const dismissError = useStore((s) => s.dismissError);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = input.current?.value ?? '';
    void observe(value).then(() => {
      if (useStore.getState().error) input.current?.focus();
      else if (input.current) input.current.value = '';
    });
  };

  return (
    <form className="search" onSubmit={submit} noValidate>
      <div className="field">
        <label className="sr-only" htmlFor={id}>
          GitHub repository
        </label>
        <input
          id={id}
          ref={input}
          name="repo"
          placeholder="owner/name or GitHub URL"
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
          Observe
        </button>
      </div>
      <p className="status" id={`${id}-status`} role="status" data-error={error !== null}>
        {error ??
          (pending &&
            (pending.preparing
              ? `GitHub is counting the commits of ${pending.repo}. This can take half a minute.`
              : `Pointing at ${pending.repo}.`))}
      </p>
    </form>
  );
}
