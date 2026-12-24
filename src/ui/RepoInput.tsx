import {
  type InputHTMLAttributes,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { formatCount } from '../core/format.ts';
import { loadKnown, searchGitHub } from '../github/source.ts';
import { type Found, type Known, matches, NOTHING_FOUND, suggest } from '../github/suggest.ts';

/** Long enough to finish a word: GitHub allows ten searches a minute. */
const PAUSE = 280;
const TALLEST = 340;

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value: string;
  onChange(value: string): void;
  /** A suggestion was chosen. The form can act on it without another click. */
  onPick(value: string): void;
  /** Suggest accounts as well. */
  accounts?: boolean;
  /** A repository that makes no sense here. */
  exclude?: string;
  input?: RefObject<HTMLInputElement | null>;
}

/**
 * A text field that knows repositories. The recorded stars and the ones already
 * opened come at once, then what GitHub finds.
 */
export function RepoInput({
  value,
  onChange,
  onPick,
  accounts = false,
  exclude,
  input,
  ...rest
}: Props) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  /** Until something is typed, the list shows what there is to try. */
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [known, setKnown] = useState<Known[]>([]);
  const [found, setFound] = useState<Found & { query: string }>({ ...NOTHING_FOUND, query: '' });
  const query = typed ? value : '';

  useEffect(() => {
    if (!open) return;
    let left = false;
    void loadKnown().then((repos) => {
      if (!left) setKnown(repos);
    });
    return () => {
      left = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !query.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const answer = await searchGitHub(query, accounts, controller.signal);
      if (!controller.signal.aborted) setFound({ ...answer, query });
    }, PAUSE);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, accounts]);

  const searching = query.trim().length > 1 && found.query !== query;
  const items = useMemo(() => {
    // While GitHub answers, keep what still fits: the list does not blink.
    const answer = searching ? { repos: matches(query, found.repos).close, owners: [] } : found;
    return suggest(query, known, query ? answer : NOTHING_FOUND, exclude);
  }, [query, known, found, searching, exclude]);
  const shown = open && (items.length > 0 || searching);
  const index = items.findIndex((item) => item.value === active);

  // On the side that has room for it, above a keyboard on a phone.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a longer list needs more room
  useLayoutEffect(() => {
    const [field, panel] = [box.current?.getBoundingClientRect(), list.current];
    if (!field || !panel) return;
    const below = (window.visualViewport?.height ?? window.innerHeight) - field.bottom;
    const up = below < 260 && field.top > below;
    // The second field of a pair is close to the right edge of a phone.
    const right = document.documentElement.clientWidth - 12;
    panel.style.left = `${Math.min(0, right - field.left - panel.offsetWidth)}px`;
    panel.dataset.side = up ? 'above' : 'below';
    panel.style.maxHeight = `${Math.min(TALLEST, Math.max(120, (up ? field.top : below) - 20))}px`;
  }, [shown, items.length]);

  useEffect(() => {
    if (index >= 0)
      list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const show = (yes: boolean) => {
    setOpen(yes);
    setActive(null);
  };
  const pick = (choice: string) => {
    setTyped(false);
    show(false);
    onChange(choice);
    onPick(choice);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return show(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const from = index < 0 && step < 0 ? 0 : index;
      setActive(items[(from + step + items.length) % items.length]?.value ?? null);
    } else if (event.key === 'Enter') {
      const choice = shown && items[index];
      if (choice) {
        event.preventDefault();
        pick(choice.value);
      } else {
        setTyped(false);
        show(false);
      }
    } else if (event.key === 'Escape' && shown) {
      // Only the list closes, not the studio around it.
      event.preventDefault();
      event.stopPropagation();
      show(false);
    }
  };

  return (
    <div className="repo-input" ref={box}>
      <input
        {...rest}
        ref={input}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown && items.length > 0}
        aria-controls={shown && items.length > 0 ? `${id}-list` : undefined}
        aria-activedescendant={shown && index >= 0 ? `${id}-${index}` : undefined}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        onChange={(event) => {
          setTyped(true);
          show(true);
          onChange(event.target.value);
        }}
        onClick={(event) => {
          if (!open) event.currentTarget.select();
          show(true);
        }}
        onBlur={() => show(false)}
        onKeyDown={onKeyDown}
      />
      {shown && (
        // Pressing the mouse there keeps the focus in the field.
        // biome-ignore lint/a11y/noStaticElementInteractions: the options have the actions
        <div className="suggestions" ref={list} onMouseDown={(event) => event.preventDefault()}>
          {items.length > 0 && (
            <div role="listbox" id={`${id}-list`} aria-label="Suggestions">
              {items.map(({ kind, value: choice, note, stars }, i) => {
                const [owner, name] = choice.split('/');
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: the field has the keyboard
                  // biome-ignore lint/a11y/useFocusableInteractive: see aria-activedescendant
                  <div
                    role="option"
                    key={`${kind}:${choice}`}
                    id={`${id}-${i}`}
                    aria-selected={i === index}
                    onClick={() => pick(choice)}
                  >
                    <span className="repo">
                      {kind === 'owner' ? (
                        <b>@{owner}</b>
                      ) : (
                        <>
                          {owner}/<b>{name}</b>
                        </>
                      )}
                    </span>
                    <span className="note">
                      {kind === 'owner'
                        ? 'Galaxy'
                        : (note ?? (stars ? `★ ${formatCount(stars)}` : ''))}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {searching && <p>Searching GitHub…</p>}
        </div>
      )}
    </div>
  );
}
