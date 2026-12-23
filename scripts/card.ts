/** Prints the SVG card of a repository. Usage: pnpm card owner/name > star.svg */
import { renderCard } from '../src/core/card.ts';
import { buildLife } from '../src/core/life.ts';
import { aggregate } from '../src/github/aggregate.ts';
import { fetchRepo, parseRepo } from '../src/github/client.ts';

const repo = parseRepo(process.argv[2] ?? '');
if (!repo) {
  console.error('Usage: pnpm card owner/name > star.svg');
  process.exit(1);
}
try {
  const token = process.env.GITHUB_TOKEN;
  const raw = await fetchRepo(repo, {
    ...(token && { token }),
    onPreparing: () => console.error('GitHub is counting commits, please wait.'),
  });
  process.stdout.write(renderCard(buildLife(aggregate(raw, Math.floor(Date.now() / 1000)))));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
