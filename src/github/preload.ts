import { githubRequest } from './client.ts';

import { Quota, quotaInfo } from './quota.ts';

const MAX_BYTES = 2 * 1024 * 1024;
const HOUR = 3600_000;

async function boundedBlob(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  let size = 0;
  const parts: BlobPart[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return new Blob(parts);
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
}

interface Preview {
  controller: AbortController;
  stats: Promise<Blob | null>;
}

export class Preloader {
  readonly budget = new Quota();
  private reset = Date.now() + HOUR;
  private busy = false;
  private entries = new Map<string, Preview>();

  private refresh() {
    if (Date.now() < this.reset) return;
    this.entries.clear();

    this.reset = Date.now() + HOUR;
  }

  quota(headers: Headers) {
    this.budget.update(quotaInfo(headers));
  }

  async prepare(repo: string, automatic = false) {
    this.refresh();
    const key = repo.toLowerCase();
    if (this.busy || this.entries.has(key) || !this.budget.allowPreview(key, automatic)) return;
    this.busy = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const stats = githubRequest(`/repos/${repo}/stats/contributors`, repo, {
      signal: controller.signal,
      onHeaders: (headers) => this.quota(headers),
    })
      .then((response) => {
        // A 202 has already started GitHub's computation. Only a visitor
        // opening this star should spend quota polling for completion.
        return response.status === 200 ? boundedBlob(response) : null;
      })
      .catch(() => null)
      .finally(() => {
        this.busy = false;
        clearTimeout(timer);
      });
    this.entries.set(key, { controller, stats });
    await stats;
  }

  async take(repo: string, signal: AbortSignal) {
    signal.throwIfAborted();
    this.refresh();
    const key = repo.toLowerCase();
    const entry = this.entries.get(key);
    if (!entry) return null;
    this.entries.delete(key);
    const stop = () => entry.controller.abort();
    signal.addEventListener('abort', stop, { once: true });
    try {
      const data = await entry.stats;
      signal.throwIfAborted();
      return data;
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }
}
