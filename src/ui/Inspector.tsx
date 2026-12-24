import { useLayoutEffect, useState } from 'react';
import { formatCount } from '../core/format.ts';
import { clamp } from '../core/physics.ts';
import blackHole from '../render/black-hole.ts?raw';
import starShader from '../render/star.ts?raw';
import { defaults, type Layers, type ViewOptions } from '../render/view.ts';
import { SOURCE } from '../version.ts';
import { CommitCount } from './CommitCount.tsx';
import { useStore } from './store.ts';

// A slice through the same leapfrog integrator used by the fragment shader.
function ray(impact: number) {
  let x = -14,
    y = impact,
    vx = 1,
    vy = 0;
  const gravity = () => (-1.5 * impact ** 2) / Math.hypot(x, y) ** 5;
  let path = `M${x} ${y}`;
  for (let i = 0; i < 100; i++) {
    const r = Math.hypot(x, y);
    if (r < 1 || r > 16) break;
    const dt = clamp((r - 0.7) * 0.22, 0.06, 2);
    const a = (gravity() * dt) / 2;
    vx += a * x;
    vy += a * y;
    x += vx * dt;
    y += vy * dt;
    const b = (gravity() * dt) / 2;
    vx += b * x;
    vy += b * y;
    path += `L${x.toFixed(3)} ${y.toFixed(3)}`;
  }
  return path;
}
const labels: Record<keyof Layers, string> = {
  wireframe: 'Surface mesh',
  gas: 'Nebula',
  sky: 'Sky',
  bloom: 'Bloom',
  streams: 'Meteors',
  planets: 'Planets',
  gazers: 'GitHub stars',
};
export function Inspector({ view }: { view: ViewOptions }) {
  const [layers, setLayers] = useState(defaults);
  const [metrics, setMetrics] = useState('Sampling frames…');
  const [impact, setImpact] = useState(3);
  const [hole, setHole] = useState(() => useStore.getState().star?.remnant === 'black-hole');
  const playing = useStore((s) => s.playing);
  const gpu = useStore((s) => s.drawing === 'ok');
  const life = useStore((s) => s.life);
  const star = useStore((s) => s.star);
  useLayoutEffect(() => {
    view.layers = layers;
  }, [view, layers]);
  useLayoutEffect(() => {
    let start = performance.now(),
      frames = 0;
    view.stats = (calls, points) => {
      frames++;
      const now = performance.now();
      if (now - start < 600) return;
      setMetrics(
        `${Math.round((frames * 1000) / (now - start))} fps · ${calls} draw calls · ${formatCount(points)} points`,
      );
      start = now;
      frames = 0;
    };
  }, [view]);
  const source = hole ? blackHole : starShader;
  const index = source.indexOf(hole ? 'vec3 pull(' : 'float mu =');
  return (
    <section className="deck side inspect">
      <small>WebGL 2 · Three.js</small>
      <h2>Behind the scenes</h2>
      {star && <CommitCount star={star} />}
      <p>{gpu ? metrics : 'Text preview only'}</p>
      <div className="buttons">
        <button type="button" onClick={() => useStore.getState().toggle()}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <input
          type="range"
          aria-label="Inspect time"
          value={star?.time ?? 0}
          max={life?.duration}
          step=".01"
          onChange={(e) => {
            useStore.setState({ playing: false });
            useStore.getState().seek(+e.target.value);
          }}
        />
      </div>
      <div className="layers">
        {(Object.keys(labels) as (keyof Layers)[]).map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={layers[k]}
              onChange={() => setLayers({ ...layers, [k]: !layers[k] })}
            />
            {labels[k]}
          </label>
        ))}
      </div>
      <label>
        Light paths · offset {impact.toFixed(2)} Rₛ
        <input
          type="range"
          min="0"
          max="7"
          step=".01"
          value={impact}
          onChange={(e) => setImpact(+e.target.value)}
        />
      </label>
      <svg
        viewBox="-14 -7.5 28 15"
        role="img"
        aria-label="Simulated light bending around a black hole"
      >
        <circle r="1" stroke="#fdad67" strokeWidth=".08" />
        {[1, 2.4, 2.65, 3, 4, 5, 6, 7, impact].map((v, i) => (
          <path
            key={i === 8 ? 'selected' : v}
            d={ray(v)}
            stroke={i === 8 ? '#ffcd85' : '#859bc38c'}
            fill="none"
            strokeWidth={i === 8 ? 0.13 : 0.06}
          />
        ))}
      </svg>
      <select
        aria-label="Shader"
        value={hole ? 'hole' : 'star'}
        onChange={(e) => setHole(e.target.value === 'hole')}
      >
        <option value="hole">Black hole · gravity</option>
        <option value="star">Star · limb darkening</option>
      </select>
      <pre>{source.slice(index).split('\n').slice(0, 4).join('\n')}</pre>
      {SOURCE && (
        <a
          href={`${SOURCE}/blob/main/src/render/${hole ? 'black-hole' : 'star'}.ts`}
          target="_blank"
          rel="noreferrer"
        >
          View shader on GitHub ↗
        </a>
      )}
    </section>
  );
}
