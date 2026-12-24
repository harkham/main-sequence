import type { ReactNode } from 'react';
import { dateOfWeek, formatCount, formatMonth } from '../core/format.ts';
import { BIRTH, BURN, type Life, type StarState } from '../core/life.ts';
import { StarCount } from './GitHubStars.tsx';

/** `children` go under the unit, beside the number. */
export function CommitCount({ star, children }: { star: StarState; children?: ReactNode }) {
  const count = star.commits;
  return (
    <span className="commit-count">
      <strong>{formatCount(count)}</strong>{' '}
      <span className="unit">{count === 1 ? 'commit' : 'commits'}</span>
      {children}
    </span>
  );
}

export function ProgressLine({
  life,
  star,
  stars,
  shown,
  fast = false,
}: {
  life: Life;
  star: StarState;
  /** GitHub stars today, and how many of them the film has counted. */
  stars: number;
  shown?: number;
  fast?: boolean;
}) {
  const epilogue = star.time > BIRTH + BURN + 0.01;
  const date = formatMonth(dateOfWeek(life.history.startWeek, star.week));

  return (
    <p className="progress-line">
      <StarCount total={stars} shown={shown} />
      <CommitCount star={star}>
        {' '}
        <span className="date">
          {star.phase === 'nebula' && star.commits === 0
            ? `Before ${date}`
            : epilogue
              ? life.hypothetical
                ? 'A future that has not happened'
                : `After ${date}`
              : date}
          {fast && <span className="fast"> ▸▸ fast-forward</span>}
        </span>
      </CommitCount>
    </p>
  );
}
