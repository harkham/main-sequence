/** Checks how much code a visitor downloads. Usage: pnpm build && pnpm size */
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

/** Compressed kilobytes. Raise a limit on purpose, never to silence the check. */
const LIMITS = { 'Before the first text': 155, 'All the code': 400 };

const folder = 'dist/assets/';
const page = readFileSync('dist/index.html', 'utf8');
const sizes = { 'Before the first text': 0, 'All the code': 0 };
for (const file of readdirSync(folder)) {
  if (!/\.(js|css)$/.test(file)) continue;
  const size = gzipSync(readFileSync(folder + file)).length / 1000;
  sizes['All the code'] += size;
  if (page.includes(file)) sizes['Before the first text'] += size;
}
if (sizes['Before the first text'] === 0) throw new Error('dist/index.html loads no code.');

for (const [name, limit] of Object.entries(LIMITS)) {
  const size = sizes[name as keyof typeof LIMITS];
  const over = size > limit;
  console.log(`${over ? '✗' : '✓'} ${name}: ${size.toFixed(1)} kB of ${limit} kB`);
  if (over) process.exitCode = 1;
}
