import { useEffect, useRef, useState } from 'react';
import type { Life } from '../core/life.ts';
import { toCss } from '../core/physics.ts';
import { spectrum } from '../core/spectrum.ts';

/** The life of a star as a band of light: one line for each week of commits. */
export function Spectrum({ life, onWidth }: { life: Life; onWidth?: (width: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setWidth(element.clientWidth);
      onWidth?.(element.clientWidth);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [onWidth]);

  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!canvas.current || !context || width === 0) return;
    const columns = Math.round(width * Math.min(2, window.devicePixelRatio));
    canvas.current.width = columns;
    canvas.current.height = 1;
    const colors = spectrum(life, columns);
    for (let x = 0; x < columns; x++) {
      const i = x * 3;
      context.fillStyle = toCss([colors[i] ?? 0, colors[i + 1] ?? 0, colors[i + 2] ?? 0]);
      context.fillRect(x, 0, 1, 1);
    }
  }, [life, width]);

  return <canvas ref={canvas} />;
}
