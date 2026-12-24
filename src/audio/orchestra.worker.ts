import { instruments } from './instruments.ts';

/** Computes the instruments away from the page, which goes on drawing meanwhile. */
self.onmessage = ({ data: rate }: MessageEvent<number>) => {
  for (const [name, make] of Object.entries(instruments)) {
    const sound = make(rate);
    self.postMessage({ name, sound }, { transfer: [sound.left.buffer, sound.right.buffer] });
  }
  self.close();
};
