import { MuteIcon, UnmuteIcon } from '@primer/octicons-react';
import { canPlay, useSound } from './sound.ts';

export function SoundButton() {
  const on = useSound((s) => s.on);
  const toggle = useSound((s) => s.toggle);
  if (!canPlay) return null;
  return (
    <button
      type="button"
      className="sound"
      aria-pressed={on}
      aria-label="Sound"
      title={on ? 'Turn the sound off (M)' : 'Turn the sound on (M)'}
      onClick={toggle}
    >
      {on ? <UnmuteIcon size={18} /> : <MuteIcon size={18} />}
    </button>
  );
}
