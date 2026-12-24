import { StarIcon } from '@primer/octicons-react/StarIcon';
import { formatCount, plural } from '../core/format.ts';

/** The same number in large. `shown` is what has been counted so far. */
export function StarCount({ total, shown = total }: { total: number; shown?: number }) {
  if (total === 0) return null;
  return (
    <span className="star-count" data-counted={shown === total} hidden={shown === 0}>
      <StarIcon size={24} aria-hidden="true" />
      <strong>{formatCount(shown)}</strong>{' '}
      <span className="unit">{shown === 1 ? 'GitHub star' : 'GitHub stars'}</span>{' '}
      <span className="date">today</span>
    </span>
  );
}

/** The observed stargazer count, independent of the date being replayed. */
export function GitHubStars({ count }: { count: number }) {
  const title = plural(count, 'GitHub star');
  return (
    <span className="github-stars" title={title}>
      <StarIcon size={16} aria-hidden="true" />
      {formatCount(count)}
      <span className="sr-only"> {count === 1 ? 'GitHub star' : 'GitHub stars'}</span>
    </span>
  );
}
