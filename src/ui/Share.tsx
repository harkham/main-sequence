import { useEffect, useState } from 'react';
import { renderCard } from '../core/card.ts';
import type { Life } from '../core/life.ts';
import { slugOf } from '../github/atlas.ts';
import type { ViewOptions } from '../render/view.ts';
import { download } from './Cinema.tsx';
import { drawPoster, HEIGHT, inWords, MIDDLE, WIDTH } from './poster.ts';
import { useStore } from './store.ts';

/** The page of the card is half its size, drawn three times finer: its points stay visible. */
const PAGE = { width: WIDTH / 2, height: HEIGHT / 2, ratio: 3, middle: MIDDLE };

interface Card {
  file: File;
  url: string;
}

/** A card of the star, as a picture to post, and as a drawing for a README. */
export function Share({ life, view }: { life: Life; view: ViewOptions }) {
  const gpu = useStore((s) => s.drawing === 'ok');
  const [card, setCard] = useState<Card | null>(null);
  const [failed, setFailed] = useState(false);
  const name = slugOf(life.history.repo);

  useEffect(() => {
    let left = false;
    let url = '';
    const make = async (picture: HTMLCanvasElement | null) => {
      try {
        const address = `${location.host}${location.pathname}`.replace(/\/$/, '');
        const poster = await drawPoster(life, picture, address);
        const blob = await new Promise<Blob | null>((done) => poster.toBlob(done, 'image/png'));
        if (left) return;
        if (!blob) throw new Error('No picture');
        url = URL.createObjectURL(blob);
        setCard({ file: new File([blob], `${name}.png`, { type: 'image/png' }), url });
      } catch (error) {
        console.error(error);
        if (!left) setFailed(true);
      }
    };
    if (gpu)
      view.photo = {
        ...PAGE,
        done(source) {
          const picture = document.createElement('canvas');
          picture.width = source.width;
          picture.height = source.height;
          picture.getContext('2d')?.drawImage(source, 0, 0);
          void make(picture);
        },
      };
    else void make(null);
    return () => {
      left = true;
      view.photo = undefined;
      URL.revokeObjectURL(url);
    };
  }, [life, view, gpu, name]);

  const sendable = card && navigator.canShare?.({ files: [card.file] });
  const send = async () => {
    if (!card) return;
    try {
      await navigator.share({ files: [card.file], text: `${life.history.repo} ${location.href}` });
    } catch {
      // Closing the menu of the system is an answer too.
    }
  };
  return (
    <section className="share">
      <div className="poster">
        {card ? (
          <img src={card.url} width={WIDTH} height={HEIGHT} alt={inWords(life)} />
        ) : (
          <p role="status">
            {failed ? 'This browser could not draw the card.' : 'Taking the picture…'}
          </p>
        )}
      </div>
      <div className="buttons">
        <button
          type="button"
          className="primary"
          disabled={!card}
          onClick={() => card && download(card.file, card.file.name)}
        >
          Download card
        </button>
        {sendable && (
          <button type="button" onClick={send}>
            Send to…
          </button>
        )}
        <CopyLink />
        <button
          type="button"
          title="A small vector card that a README can show"
          onClick={() =>
            download(new Blob([renderCard(life)], { type: 'image/svg+xml' }), `${name}.svg`)
          }
        >
          SVG for a README
        </button>
      </div>
    </section>
  );
}

function CopyLink() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copy this link', window.location.href);
    }
  };
  return (
    <button type="button" onClick={copy}>
      <span aria-live="polite">{copied ? 'Link copied' : 'Copy link'}</span>
    </button>
  );
}
