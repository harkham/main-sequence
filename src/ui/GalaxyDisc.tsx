import { useEffect, useRef } from 'react';
import { extent } from './skyMap.ts';

let last: { owner: string; texture: ImageBitmap } | undefined;

// The film and the interactive map share the same procedural texture.
export function useDisc(owner: string) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const draw = (texture: ImageBitmap) => {
      element.width = texture.width;
      element.height = texture.height;
      element.getContext('2d')?.drawImage(texture, 0, 0);
      element.dataset.ready = '';
    };
    if (last?.owner === owner) return draw(last.texture);
    const worker = new Worker(new URL('./galaxy.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<ImageBitmap>) => {
      last?.texture.close();
      last = { owner, texture: data };
      draw(data);
      worker.terminate();
    };
    worker.postMessage(owner);
    return () => worker.terminate();
  }, [owner]);

  return canvas;
}

export function GalaxyDisc({ owner, rx, ry }: { owner: string; rx: number; ry: number }) {
  const canvas = useDisc(owner);
  return (
    <div className="galaxy-window" aria-hidden="true">
      <div
        className="projection"
        style={{ width: 2 * rx * extent, height: 2 * rx * extent, transform: `scaleY(${ry / rx})` }}
      >
        <canvas ref={canvas} />
      </div>
    </div>
  );
}
