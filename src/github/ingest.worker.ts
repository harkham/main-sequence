/// <reference lib="webworker" />
import type { History } from '../core/types.ts';
import { aggregate } from './aggregate.ts';
import { type FailureKind, fetchRepo, ObservationError } from './client.ts';

export type IngestMessage =
  | { type: 'preparing' }
  | { type: 'done'; history: History }
  | { type: 'failed'; kind: FailureKind; message: string };

/**
 * Contributor statistics can weigh 70 MB for the largest repositories.
 * Downloading and folding them here keeps the animation smooth.
 */
self.onmessage = async ({ data: repo }: MessageEvent<string>) => {
  const post = (message: IngestMessage) => self.postMessage(message);
  try {
    const raw = await fetchRepo(repo, {
      onPreparing: () => post({ type: 'preparing' }),
    });
    post({
      type: 'done',
      history: aggregate(raw, Math.floor(Date.now() / 1000)),
    });
  } catch (error) {
    post({
      type: 'failed',
      kind: error instanceof ObservationError ? error.kind : 'network',
      message: error instanceof Error ? error.message : 'Something went wrong. Try again.',
    });
  }
};
