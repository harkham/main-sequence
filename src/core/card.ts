import { formatMass, formatTemperature, plural } from './format.ts';
import { type Life, stateAt } from './life.ts';
import { stageName } from './narrative.ts';
import { blackbody, clamp, toCss } from './physics.ts';
import { hash, random } from './random.ts';
import { spectrum, starlight } from './spectrum.ts';
import { FREE, RINGS, ringsOf, scattered } from './stargazers.ts';
import type { Contributor, Remnant } from './types.ts';

const escapeXml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const WIDTH = 640;
const HEIGHT = 200;
const COLUMNS = 160;

const AROUND: Record<Remnant, string> = {
  'black-hole': '',
  'neutron-star':
    '<g transform="rotate(38 520 86)" fill="url(#b)"><path d="M519 86L506-60h28L521 86z"/><path d="M519 86L506 232h28L521 86z"/></g>',
  'white-dwarf':
    '<ellipse cx="520" cy="86" rx="92" ry="74" fill="url(#n)" transform="rotate(-18 520 86)"/>',
};

/** The five busiest people around the star. Orbits are cut in two: half of each one is behind it. */
function orbits(contributors: Contributor[], radius: number, light: string) {
  const crew = contributors.toSorted((a, b) => b.commits - a.commits).slice(0, 5);
  const step = (106 - radius) / Math.max(4, crew.length);
  const halves = { back: '', front: '' };
  for (const [i, { commits }] of crew.entries()) {
    const rx = radius + 14 + step * i;
    const ry = rx * 0.24;
    const arc = (sweep: number) =>
      `<path d="M${(520 - rx).toFixed(1)} 86a${rx.toFixed(1)} ${ry.toFixed(1)} 0 0 ${sweep} ${(2 * rx).toFixed(1)} 0"/>`;
    halves.back += arc(1);
    halves.front += arc(0);
    // The golden angle never lines up two planets.
    const angle = 0.5 + i * 2.4;
    const x = rx * Math.cos(angle);
    const y = ry * Math.sin(angle);
    const size = 2 + 3 * (commits / (crew[0]?.commits || 1)) ** 0.5;
    // In front of the star, only the night side shows.
    const fill = y > 0 && Math.hypot(x, y) < radius ? '#000' : light;
    halves[y > 0 ? 'front' : 'back'] +=
      `<circle cx="${(520 + x).toFixed(1)}" cy="${(86 + y).toFixed(1)}" r="${size.toFixed(1)}" fill="${fill}" stroke="#000"/>`;
  }
  const wrap = (content: string) =>
    `<g transform="rotate(-10 520 86)" fill="none" stroke="#fff" stroke-opacity=".28">${content}</g>`;
  return { back: wrap(halves.back), front: wrap(halves.front) };
}

/** GitHub stars: free points of light up to a hundred, then rings, as in the simulation. */
function gazers({ repo, stars }: Life['history'], radius: number) {
  const next = random(hash(repo));
  const free = Array.from({ length: Math.min(stars, FREE) }, () => {
    const angle = 2 * Math.PI * next();
    const away = radius + 7 + 38 * next() ** 1.4;
    return `M${(520 + away * Math.cos(angle)).toFixed(1)} ${(86 + away * Math.sin(angle)).toFixed(1)}h0`;
  }).join('');
  const inner = radius * 1.15 + 7;
  const step = Math.min(13, (116 - inner) / RINGS);
  const halves = { back: '', front: '' };
  for (const [i, { fill }] of ringsOf(stars).entries()) {
    const strands = Math.max(1, Math.round(4 * fill));
    for (let strand = 0; strand < strands; strand++) {
      const rx = inner + step * (i + 0.17 * strand);
      const ry = rx * 0.34;
      const arc = (sweep: number) =>
        `<path d="M${(520 - rx).toFixed(1)} 86a${rx.toFixed(1)} ${ry.toFixed(1)} 0 0 ${sweep} ${(2 * rx).toFixed(1)} 0" stroke-dasharray="0 ${(i ? 1.7 : 3.4) + 0.2 * strand}"/>`;
      halves.back += arc(1);
      halves.front += arc(0);
    }
  }
  const wrap = (content: string) =>
    content &&
    `<g transform="rotate(-20 520 86)" fill="none" stroke="#ffd48a" stroke-width="1.3" stroke-linecap="round">${content}</g>`;
  const dots = free && `<path d="${free}" stroke-width="${stars > 20 ? 2 : 3.4}"/>`;
  return { back: wrap(dots + halves.back), front: wrap(halves.front) };
}

/** Too few commits for a star: its dust, and one brighter grain for each of them. */
function dustCloud({ repo }: Life['history'], commits: number, light: string) {
  const next = random(hash(`${repo}/dust`));
  const grains = (count: number, reach: number) =>
    Array.from({ length: count }, () => {
      const angle = 2 * Math.PI * next();
      const away = reach * (0.2 + 0.8 * next() ** 0.8);
      return `M${(520 + away * Math.cos(angle)).toFixed(1)} ${(86 + 0.72 * away * Math.sin(angle)).toFixed(1)}h0`;
    }).join('');
  return `<g transform="rotate(-18 520 86)" fill="none" stroke-linecap="round"><ellipse cx="520" cy="86" rx="104" ry="70" fill="url(#g)"/><path d="${grains(150, 100)}" stroke="${light}" stroke-width="1.4" opacity=".6"/><path d="${grains(commits, 56)}" stroke="#fff" stroke-width="4.5"/></g>`;
}

/** A self-contained SVG portrait of a star, made to be shown in a README. */
export function renderCard(life: Life, story?: { title: string; lines: string[] }): string {
  const height = story ? HEIGHT + 184 : HEIGHT;
  const ending = story
    ? `<rect y="${HEIGHT}" width="${WIDTH}" height="184" fill="#090d18"/>
<text x="28" y="243" font-size="24" font-weight="700">${escapeXml(story.title)}</text>
${story.lines
  .slice(0, 3)
  .map(
    (line, i) =>
      `<text class="q" x="28" y="${278 + 27 * i}" font-size="18">${escapeXml(line)}</text>`,
  )
  .join('')}
<text x="610" y="361" text-anchor="end" font-size="14">Main Sequence</text>`
    : '';

  const state = stateAt(life, life.duration);
  const { history } = life;
  const [owner = '', name = ''] = history.repo.split('/');
  const light = starlight(state);
  const glow = toCss(light);
  const rim = toCss(blackbody(Math.max(2000, state.temperature * 0.6), 2));
  const hole = state.remnant === 'black-hole';
  const cloud = state.phase === 'nebula';
  const radius = state.remnant
    ? hole
      ? clamp(15 + 3.2 * Math.log2(state.mass / 7), 15, 28)
      : 7
    : 26 + 13 * Math.log10(1 + state.radius);
  // The disc shines when it is fed, and is a mere trace when it is not.
  const disc = Math.round(radius * 3.4);
  const tilt = Math.round(radius * 0.62);
  const shine = Number((0.12 + 0.88 * state.accretion).toFixed(2));
  const nameSize = clamp(560 / Math.max(8, name.length), 26, 52);

  // A project that still gets commits must not look dead on somebody's page.
  const stage = stageName(life, state);
  const feeding = state.phase === 'feeding' ? ', still growing' : '';
  const condition = life.hypothetical ? ' if every commit stopped' : '';
  const verb = life.hypothetical ? 'would become' : 'is';
  const article = /^[aeiou]/i.test(stage) ? 'an' : 'a';
  const description = `${history.repo} ${verb} ${article} ${stage.toLowerCase()}${condition}`;

  const colors = spectrum(life, COLUMNS);
  const bar = WIDTH / COLUMNS;
  const lines = Array.from({ length: COLUMNS }, (_, x) => {
    const color = toCss([colors[x * 3] ?? 0, colors[x * 3 + 1] ?? 0, colors[x * 3 + 2] ?? 0]);
    return `<rect x="${x * bar}" y="172" width="${bar + 0.5}" height="28" fill="${color}"/>`;
  }).join('');

  // Each ending has its own silhouette: a lit ring, two beams, or a shell of gas.
  const around = state.remnant
    ? { back: AROUND[state.remnant], front: '' }
    : orbits(history.contributors, radius, toCss(starlight(state)));
  const crowd = scattered(state.remnant) ? { back: '', front: '' } : gazers(history, radius);
  const body = hole
    ? `<ellipse cx="520" cy="86" rx="${disc}" ry="${tilt}" fill="none" stroke="${glow}" stroke-width="7" opacity="${shine}"/><circle cx="520" cy="86" r="${radius.toFixed(1)}" fill="#000" stroke="${glow}" stroke-width="3" stroke-opacity="${Math.max(0.35, shine)}"/><path d="M${520 - disc} 86a${disc} ${tilt} 0 0 0 ${2 * disc} 0" fill="none" stroke="${glow}" stroke-width="7" stroke-opacity="${shine}"/>`
    : cloud
      ? `${crowd.back}${dustCloud(history, state.commits, glow)}${crowd.front}`
      : `${around.back}${crowd.back}<circle cx="520" cy="86" r="${radius.toFixed(1)}" fill="url(#s)"/>${crowd.front}${around.front}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-label="${escapeXml(description)}">
<defs>
<radialGradient id="g"><stop offset="0" stop-color="${glow}" stop-opacity="${hole ? shine * 0.75 : 0.75}"/><stop offset=".35" stop-color="${glow}" stop-opacity="${hole ? shine * 0.22 : 0.22}"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>
<radialGradient id="s"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="${glow}"/><stop offset="1" stop-color="${rim}"/></radialGradient>
<linearGradient id="b" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="-34" y2="206"><stop offset="0" stop-color="#cfe0ff" stop-opacity="0"/><stop offset=".5" stop-color="#eef4ff"/><stop offset="1" stop-color="#cfe0ff" stop-opacity="0"/></linearGradient>
<radialGradient id="n"><stop offset=".12" stop-color="#2fd0b4" stop-opacity=".1"/><stop offset=".52" stop-color="#2fd0b4" stop-opacity=".34"/><stop offset=".72" stop-color="#ff8a4c" stop-opacity=".5"/><stop offset="1" stop-color="#ff5a36" stop-opacity="0"/></radialGradient>
<clipPath id="c"><rect width="${WIDTH}" height="${HEIGHT}" rx="12"/></clipPath>
</defs>
<style>text{font-family:"Mona Sans",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;fill:#fff}.q{fill:#b4bac8}@media(prefers-reduced-motion:no-preference){#h{animation:b 6s ease-in-out infinite;transform-origin:520px 86px}@keyframes b{50%{transform:scale(1.08)}}}</style>
<g clip-path="url(#c)">
<rect width="${WIDTH}" height="${HEIGHT}"/>
<circle id="h" cx="520" cy="86" r="${(radius * 2.4 + 50).toFixed(1)}" fill="url(#g)"/>
${body}
<text class="q" x="28" y="42" font-size="15">${escapeXml(owner)}</text>
<text x="26" y="${(46 + nameSize * 0.86).toFixed(1)}" font-size="${nameSize.toFixed(1)}" font-weight="700" letter-spacing="-1">${escapeXml(name)}</text>
<text x="28" y="128" font-size="17" font-weight="600" style="fill:${glow}">${escapeXml(condition ? `${stage},${condition}` : `${stage}${feeding}`)}</text>
<text class="q" x="28" y="152" font-size="14">${escapeXml(`${formatMass(state.mass)}, ${state.temperature > 0 && !cloud ? `${formatTemperature(state.temperature)}, ` : ''}${plural(history.totalCommits, 'commit')}${history.stars ? `, ${plural(history.stars, 'GitHub star')}` : ''}`)}</text>
${lines}
</g>${ending}
</svg>
`;
}
