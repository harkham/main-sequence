/// <reference lib="webworker" />
import type { History } from '../core/types.ts';
import { aggregate, type RepoResponse } from './aggregate.ts';
import { type FailureKind, fetchRepo, ObservationError } from './client.ts';
import { fetchTree, type Tree } from './explore.ts';

import { quotaInfo } from './quota.ts';

export type IngestJob =
  | { type: 'history'; repo: string; prepared: Blob | null; known?: RepoResponse }
  | { type: 'tree'; repo: string; path: string };

export type IngestMessage =
  | { type: 'quota'; info: ReturnType<typeof quotaInfo> }
  | { type: 'reading'; retryAt: number | null }
  | { type: 'history'; history: History }
  | { type: 'tree'; tree: Tree }
  | { type: 'failed'; kind: FailureKind; message: string };

/** Both contributor statistics and recursive trees can weigh tens of MB. */
self.onmessage = async ({ data: job }: MessageEvent<IngestJob>) => {
  const post = (message: IngestMessage) => self.postMessage(message);
  const onHeaders = (headers: Headers) => post({ type: 'quota', info: quotaInfo(headers) });
  try {
    if (job.type === 'tree') {
      post({ type: 'tree', tree: await fetchTree(job.repo, job.path, { onHeaders }) });
      return;
    }
    const raw = await fetchRepo(
      job.repo,
      {
        onHeaders,
        onReading: () => post({ type: 'reading', retryAt: null }),
        onPreparing: (delay) => post({ type: 'reading', retryAt: Date.now() + delay }),
      },
      job.prepared,
      job.known,
    );
    post({
      type: 'history',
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
