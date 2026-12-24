import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { dateOfWeek, formatMonth, plural } from '../core/format.ts';
import type { Life, StarState } from '../core/life.ts';
import { captionAt } from '../core/narrative.ts';
import { gatheredAt } from '../core/stargazers.ts';
import { summary } from '../core/studio.ts';
import { slugOf } from '../github/atlas.ts';
import type { ViewOptions } from '../render/view.ts';
import { SoundButton } from './SoundButton.tsx';
import { soundTrack } from './sound.ts';
import { useStore } from './store.ts';
import { PlayButton, Scrubber, seekByKey } from './Timeline.tsx';

/** How long the controls stay after the last move, in milliseconds. */
const REST = 2200;

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function subtitle(life: Life, s: StarState) {
  if (s.time >= life.duration) {
    const end = summary(life);
    return { title: end.title, text: `${end.lines[0]} ${end.lines[2]}` };
  }
  return captionAt(life, s);
}

/** Copy before WebGL clears its drawing buffer. Centre-crop the camera, not the page. */
function frame(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  life: Life,
  state: StarState,
) {
  const w = 720,
    h = 1280;
  const scale = Math.max(w / source.width, h / source.height);
  const sw = source.width * scale,
    sh = source.height * scale;
  ctx.drawImage(source, (w - sw) / 2, (h - sh) / 2, sw, sh);
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, '#000c');
  shade.addColorStop(0.24, '#0000');
  shade.addColorStop(0.55, '#0000');
  shade.addColorStop(1, '#000');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  ctx.font = '600 30px system-ui';
  ctx.fillText(life.history.repo, 360, 104, 640);
  ctx.save();
  ctx.shadowColor = '#000';
  ctx.shadowBlur = 12;
  ctx.font = 'bold 52px system-ui';
  ctx.fillText(plural(state.commits, 'commit'), 360, 176, 640);
  const stars = gatheredAt(life, state.time);
  if (stars > 0) {
    ctx.font = '600 34px system-ui';
    ctx.fillStyle = '#ffd98a';
    ctx.fillText(`★ ${plural(stars, 'GitHub star')}`, 360, 228, 640);
    ctx.fillStyle = 'white';
  }
  ctx.restore();
  const { title, text } = subtitle(life, state);
  ctx.font = 'bold 47px system-ui';
  ctx.fillText(title, 360, 936, 640);
  ctx.font = '30px system-ui';
  let line = '',
    y = 994;
  for (const word of text.split(' ')) {
    if (ctx.measureText(line + word).width > 610) {
      ctx.fillText(line, 360, y);
      line = '';
      y += 39;
    }
    line += `${word} `;
  }
  ctx.fillText(line, 360, y, 635);
  ctx.font = '24px system-ui';
  ctx.fillStyle = '#cbd7ee';
  ctx.fillText(
    `MAIN SEQUENCE   /   ${formatMonth(dateOfWeek(life.history.startWeek, state.week))}`,
    360,
    1190,
  );
}

export function useAwake(initial = false) {
  const [awake, setAwake] = useState(initial);
  // Nothing but the picture, until the mouse moves.
  useEffect(() => {
    let timer = 0;
    let x = Number.NaN;
    let y = Number.NaN;
    const wake = () => {
      setAwake(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setAwake(false), REST);
    };
    const onMove = (event: PointerEvent) => {
      // Some browsers send a move when the page changes under a mouse that is still.
      if (event.screenX === x && event.screenY === y) return;
      x = event.screenX;
      y = event.screenY;
      wake();
    };
    if (initial) wake();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [initial]);

  return awake;
}

export function Cinema({ life, view }: { life: Life; view: ViewOptions }) {
  const close = useStore((s) => s.openStudio);
  const gpu = useStore((s) => s.drawing === 'ok');
  const awake = useAwake();
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  const supported =
    gpu &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';
  useLayoutEffect(() => {
    view.cinema = true;
    return () => {
      if (recorder.current?.state === 'recording') recorder.current.stop();
      // Strict mode mounts twice: stay in full screen as long as the film is open.
      if (document.fullscreenElement && useStore.getState().studio?.tool !== 'Cinema')
        void document.exitFullscreen();
    };
  }, [view]);

  // The browser keeps Escape for itself in full screen: leaving one leaves both.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) close(null);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [close]);

  // The keys of a video player work wherever the focus is.
  useEffect(() => {
    if (recording) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement;
      if (target.closest('input')) return;
      if (event.key !== ' ') seekByKey(event);
      else if (!target.closest('button')) {
        event.preventDefault();
        useStore.getState().toggle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [recording]);

  function record() {
    if (recorder.current) {
      if (recorder.current.state === 'recording') recorder.current.stop();
      return;
    }
    let stream: MediaStream | undefined;
    try {
      const video = document.createElement('canvas');
      video.width = 720;
      video.height = 1280;
      const ctx = video.getContext('2d');
      if (!ctx) throw new Error();
      stream = video.captureStream(30);
      const sound = soundTrack();
      if (sound) stream.addTrack(sound);
      const type = [
        sound ? 'video/webm;codecs=vp9,opus' : 'video/webm;codecs=vp9',
        'video/webm',
        'video/mp4',
      ].find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, {
        mimeType: type,
        videoBitsPerSecond: 5500000,
        audioBitsPerSecond: 192000,
      });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onerror = () => setError('Recording interrupted by the browser.');
      rec.onstop = () => {
        for (const track of stream?.getTracks() ?? []) track.stop();
        view.capture = undefined;
        recorder.current = null;
        setRecording(false);
        if (!chunks.length) {
          setError('No video frames were captured.');
          return;
        }
        download(
          new Blob(chunks, { type: rec.mimeType }),
          slugOf(life.history.repo) + (rec.mimeType.includes('mp4') ? '.mp4' : '.webm'),
        );
      };
      rec.start(500);
      recorder.current = rec;
      setRecording(true);
      setError('');
      let endAt = 0;
      view.capture = (canvas, s) => {
        if (rec.state !== 'recording') return;
        frame(ctx, canvas, life, s);
        if (s.time >= life.duration) {
          if (!endAt) endAt = performance.now() + 2400;
          if (performance.now() >= endAt) rec.stop();
        }
      };
      const store = useStore.getState();
      if (!store.playing) store.toggle();
    } catch {
      for (const track of stream?.getTracks() ?? []) track.stop();
      setError('This browser could not start a vertical recording.');
    }
  }
  const recordLabel = recording ? 'Stop & save' : 'Record 9:16';
  return (
    <div className="cinema" data-awake={awake}>
      {error && <p role="alert">{error}</p>}
      <div className="cinema-bar">
        <div className="cinema-line" inert={recording}>
          <PlayButton />
          <Scrubber />
        </div>
        {supported && (
          <button
            type="button"
            className="record"
            aria-pressed={recording}
            aria-label={recordLabel}
            title={recordLabel}
            onClick={record}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {recording ? (
                <path d="M7 7h10v10H7z" fill="currentColor" />
              ) : (
                <circle cx="12" cy="12" r="5.5" fill="currentColor" />
              )}
            </svg>
          </button>
        )}
        <SoundButton />
        <button type="button" aria-label="Close" title="Close (Esc)" onClick={() => close(null)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 7l10 10M17 7L7 17" stroke="currentColor" strokeWidth="2" />
          </svg>
        </button>
      </div>
    </div>
  );
}
