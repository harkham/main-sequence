import { MuteIcon, UnmuteIcon } from '@primer/octicons-react';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { canPlay, useSound } from './sound.ts';

/**
 * The speaker, with its volume underneath. A mouse or the keyboard finds the slider as
 * soon as it reaches the button. A finger cannot hover: its first tap shows the slider,
 * and only the next one turns the sound off.
 */
export function SoundButton() {
  const { on, volume, toggle, setVolume, wake } = useSound();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  /** What pressed the button. The click itself does not say it in every Safari. */
  const pressedBy = useRef('');
  const loud = on && volume > 0;

  useEffect(() => {
    if (!open) return;
    // Anywhere else on the page, or a drag of the slider that ended there.
    const away = ({ target }: Event) => {
      if (!root.current?.contains(target as Node)) setOpen(false);
    };
    const events = ['pointerdown', 'pointerup'] as const;
    for (const event of events) window.addEventListener(event, away);
    return () => {
      for (const event of events) window.removeEventListener(event, away);
    };
  }, [open]);

  if (!canPlay) return null;
  const hover = (over: boolean) => (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && !event.buttons) setOpen(over);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only shows the slider early, which the button and the keyboard do too.
    <div
      className="sound"
      ref={root}
      onPointerEnter={hover(true)}
      onPointerLeave={hover(false)}
      onFocus={({ target }) => {
        if (target.matches(':focus-visible')) setOpen(true);
      }}
      onBlur={({ relatedTarget }) => {
        if (relatedTarget && !root.current?.contains(relatedTarget)) setOpen(false);
      }}
      onKeyDown={({ key }) => {
        if (key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        aria-pressed={loud}
        aria-label="Sound"
        title={loud ? 'Turn the sound off (M)' : 'Turn the sound on (M)'}
        onPointerDown={({ pointerType }) => {
          pressedBy.current = pointerType;
        }}
        onClick={() => {
          const hovers = pressedBy.current !== 'touch' && pressedBy.current !== 'pen';
          pressedBy.current = '';
          if (loud && !open && !hovers) wake();
          else toggle();
          setOpen(true);
        }}
      >
        {loud ? <UnmuteIcon size={18} /> : <MuteIcon size={18} />}
      </button>
      {on && open && (
        <div className="volume">
          <div>
            <input
              type="range"
              aria-label="Volume"
              aria-valuetext={`${Math.round(volume * 100)}%`}
              min="0"
              max="1"
              step="0.05"
              value={volume}
              onChange={(event) => setVolume(+event.target.value)}
            />
            <output aria-hidden="true">{Math.round(volume * 100)}</output>
          </div>
        </div>
      )}
    </div>
  );
}
