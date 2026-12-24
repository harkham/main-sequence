import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { dateOfWeek, formatMonth, plural } from '../core/format.ts';
import type { Life, StarState } from '../core/life.ts';
import { captionAt } from '../core/narrative.ts';
import { gatheredAt } from '../core/stargazers.ts';
import { summary } from '../core/studio.ts';
import { slugOf } from '../github/atlas.ts';
import type { ViewOptions } from '../render/view.ts';
import { CommitCount } from './CommitCount.tsx';
import { StarCount } from './GitHubStars.tsx';
import { soundTrack } from './sound.ts';
import { useStore } from './store.ts';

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

export function Cinema({ life, view }: { life: Life; view: ViewOptions }) {
  const star = useStore((s) => s.star);
  const playing = useStore((s) => s.playing);
  const gpu = useStore((s) => s.drawing === 'ok');
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  const fullscreen = useRef(false);
  const supported =
    gpu &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';
  useLayoutEffect(() => {
    view.cinema = true;
    return () => {
      if (recorder.current?.state === 'recording') recorder.current.stop();
      if (fullscreen.current && document.fullscreenElement) void document.exitFullscreen();
    };
  }, [view]);
  useEffect(() => {
    const dialog = document.querySelector('.studio');
    let timer = 0;
    const wake = () => {
      dialog?.classList.remove('dark');
      clearTimeout(timer);
      if (playing) timer = window.setTimeout(() => dialog?.classList.add('dark'), 3200);
    };
    wake();
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      clearTimeout(timer);
      dialog?.classList.remove('dark');
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [playing]);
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
  if (!star) return null;
  const { title, text } = subtitle(life, star);
  return (
    <>
      <div className="subtitles">
        <div className="counts">
          <StarCount total={life.history.stars} shown={gatheredAt(life, star.time)} />
          <CommitCount star={star} />
        </div>
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
      <div className="cinema-buttons buttons">
        <button type="button" disabled={recording} onClick={() => useStore.getState().toggle()}>
          {playing ? 'Pause' : star.time >= life.duration ? 'Replay' : 'Play'}
        </button>
        <button
          type="button"
          disabled={recording}
          onClick={() => {
            useStore.getState().seek(0);
            useStore.setState({ playing: true });
          }}
        >
          Restart
        </button>
        {document.fullscreenEnabled && (
          <button
            type="button"
            onClick={async () => {
              try {
                if (document.fullscreenElement) await document.exitFullscreen();
                else {
                  await document.documentElement.requestFullscreen();
                  fullscreen.current = true;
                }
              } catch {
                setError('Fullscreen unavailable.');
              }
            }}
          >
            Fullscreen
          </button>
        )}
        {supported ? (
          <button type="button" className="primary" onClick={record}>
            {recording ? 'Stop & save' : 'Record 9:16'}
          </button>
        ) : (
          <span>Video capture unavailable</span>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </>
  );
}
