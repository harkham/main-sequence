import { formatCount } from '../core/format.ts';
import { type Life, stateAt } from '../core/life.ts';
import { contributorTotal } from '../core/narrative.ts';
import { toCss } from '../core/physics.ts';
import { spectrum, starlight, yearTicks } from '../core/spectrum.ts';
import { summary } from '../core/studio.ts';

/** Four by five: the tallest picture that feeds show whole. */
export const WIDTH = 1080;
export const HEIGHT = 1350;
/** Where the star is, from the top: 0 to 1. */
export const MIDDLE = 0.44;

const MARGIN = 72;
const INNER = WIDTH - 2 * MARGIN;
const BAND = 132;
const FAMILY = '"Mona Sans Variable", ui-sans-serif, system-ui, sans-serif';
const SOFT = '#c3cad9';

/** What the card says, for those who cannot see it. */
export function inWords(life: Life): string {
  const { ending, story } = words(life);
  return `${life.history.repo}: ${ending}. ${story}`;
}

function words(life: Life) {
  const { lines } = summary(life);
  const [first = '', , highlight = '', ending = ''] = lines;
  return {
    ending,
    story: `${life.hypothetical ? 'If every commit stopped. ' : ''}${first} ${highlight}`,
  };
}

/** Lays out the card around a picture of the star, or a drawing when WebGL is missing. */
export async function drawPoster(
  life: Life,
  picture: HTMLCanvasElement | null,
  address: string,
): Promise<HTMLCanvasElement> {
  // A canvas does not wait for its font. Offline, the next one in the list will do.
  await Promise.allSettled(
    [500, 650, 800].map((weight) => document.fonts.load(`${weight} 40px ${FAMILY}`)),
  );
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No 2D canvas');
  const { history } = life;
  const state = stateAt(life, life.duration);
  const light = toCss(starlight(state));
  const [owner = '', name = ''] = history.repo.split('/');
  const { ending, story } = words(life);

  const write = (
    text: string,
    x: number,
    y: number,
    size: number,
    { weight = 500, color = '#fff', align = 'left' as CanvasTextAlign, most = INNER } = {},
  ) => {
    context.font = `${weight} ${size}px ${FAMILY}`;
    context.fillStyle = color;
    context.textAlign = align;
    if ('letterSpacing' in context)
      context.letterSpacing = size > 60 ? `${(-0.03 * size).toFixed(1)}px` : '0px';
    context.fillText(text, x, y, most);
  };

  context.fillStyle = '#000';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  if (picture) {
    context.imageSmoothingQuality = 'high';
    context.drawImage(picture, 0, 0, WIDTH, HEIGHT);
  } else drawStar(context, light, state.remnant === 'black-hole');

  // The sky darkens towards the words, and not around the star.
  const shade = context.createLinearGradient(0, 0, 0, HEIGHT);
  shade.addColorStop(0, 'rgb(0 0 0 / 0.72)');
  shade.addColorStop(0.24, 'rgb(0 0 0 / 0)');
  shade.addColorStop(0.6, 'rgb(0 0 0 / 0)');
  shade.addColorStop(0.77, 'rgb(0 0 0 / 0.78)');
  shade.addColorStop(1, 'rgb(0 0 0 / 0.94)');
  context.fillStyle = shade;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  write(address, WIDTH - MARGIN, 96, 25, { color: SOFT, align: 'right', most: 480 });
  write(owner, MARGIN, 96, 32, { weight: 650, most: 430 });
  // As large as the name allows. A very long one gets narrower letters instead of tiny ones.
  context.font = `800 100px ${FAMILY}`;
  const size = Math.min(
    172,
    Math.max(76, (100 * INNER) / (context.measureText(name).width * 0.96)),
  );
  write(name, MARGIN - 0.04 * size, 118 + 0.76 * size, size, { weight: 800 });

  write(ending, MARGIN - 2, 958, 66, { weight: 800, color: light });
  write(story, MARGIN, 1004, 28, { color: SOFT });

  const facts = [
    [history.totalCommits, formatCount(history.totalCommits), 'commit'],
    [history.stars, formatCount(history.stars), 'GitHub star'],
    [history.contributorCount, contributorTotal(history.contributorCount), 'contributor'],
  ] as const;
  for (const [i, [count, text, label]] of facts.entries()) {
    const x = MARGIN + (i * INNER) / 3;
    const most = INNER / 3 - 20;
    write(text, x, 1100, 50, { weight: 650, most });
    write(count === 1 ? label : `${label}s`, x, 1134, 25, { color: SOFT, most });
  }

  drawLife(context, life);
  let free = MARGIN;
  for (const { label, at } of yearTicks(life, 9)) {
    const x = (at / life.duration) * WIDTH;
    if (x < free || x > WIDTH - MARGIN) continue;
    write(label, x, HEIGHT - BAND - 14, 21, { color: SOFT });
    free = x + 84;
  }
  return canvas;
}

/** The spectrum of the whole life along the bottom edge, and the light it throws above. */
function drawLife(context: CanvasRenderingContext2D, life: Life) {
  const strip = (columns: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = columns;
    canvas.height = 1;
    const colors = spectrum(life, columns);
    const paint = canvas.getContext('2d');
    for (let x = 0; paint && x < columns; x++) {
      const [r = 0, g = 0, b = 0] = colors.subarray(3 * x);
      paint.fillStyle = toCss([r, g, b]);
      paint.fillRect(x, 0, 1, 1);
    }
    return canvas;
  };
  const top = HEIGHT - BAND;
  const glow = strip(24);
  context.save();
  context.globalCompositeOperation = 'lighter';
  // Thin slices, each one fainter than the one below.
  for (let i = 0; i < 40; i++) {
    context.globalAlpha = 0.34 * (1 - i / 40) ** 2;
    context.drawImage(glow, 0, top - 3 * (i + 1), WIDTH, 3);
  }
  context.restore();
  context.imageSmoothingEnabled = false;
  context.drawImage(strip(WIDTH / 2), 0, top, WIDTH, BAND);
}

function drawStar(context: CanvasRenderingContext2D, light: string, hole: boolean) {
  const [x, y] = [WIDTH / 2, HEIGHT * MIDDLE];
  const disc = (radius: number, stops: readonly [number, string][]) => {
    const fill = context.createRadialGradient(x, y, 0, x, y, radius);
    for (const [at, color] of stops) fill.addColorStop(at, color);
    context.fillStyle = fill;
    context.fillRect(0, 0, WIDTH, HEIGHT);
  };
  context.globalAlpha = 0.5;
  disc(520, [
    [0, light],
    [1, 'transparent'],
  ]);
  context.globalAlpha = 1;
  if (hole)
    disc(230, [
      [0.62, '#000'],
      [0.66, '#fff'],
      [0.74, light],
      [1, 'transparent'],
    ]);
  else
    disc(200, [
      [0, '#fff'],
      [0.6, '#fff'],
      [0.97, light],
      [1, 'transparent'],
    ]);
}
