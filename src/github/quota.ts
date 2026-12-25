import { ObservationError } from './client.ts';

const KEY = 'main-sequence:quota:1';
const HOUR = 3600_000;
/** Out of 60 an hour. A film needs one request for each star it visits, and a second
 * one when GitHub was still counting. */
const PREVIEWS = 24;
const AUTOMATIC = 20;

export function quotaInfo(headers: Headers) {
  const count = headers.get('x-ratelimit-remaining');
  const retry = Number(headers.get('retry-after')) * 1000;
  return {
    remaining: count === null ? undefined : Number(count),
    reset: Number(headers.get('x-ratelimit-reset')) * 1000,
    retryAt: retry > 0 ? Date.now() + retry : 0,
  };
}

interface Budget {
  blocked: number;
  reserve: number;
  attempts: { repo: string; at: number; automatic: boolean }[];
}

// Keep the budget across navigations and tabs. Private browsing may disable storage.
export class Quota {
  private budget: Budget = { blocked: 0, reserve: 0, attempts: [] };

  private read() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (Array.isArray(saved?.attempts)) this.budget = saved;
    } catch {
      /* use memory */
    }
    return this.budget;
  }

  private save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.budget));
    } catch {
      /* use memory */
    }
  }

  update({ remaining, reset, retryAt }: ReturnType<typeof quotaInfo>) {
    if (!retryAt && (remaining === undefined || remaining > 20)) return;
    const budget = this.read();
    const until = reset > Date.now() ? reset : Date.now() + 60_000;
    if (remaining === 0 || retryAt)
      budget.blocked = Math.max(budget.blocked, remaining === 0 ? until : 0, retryAt);
    if (remaining !== undefined && remaining <= 20)
      budget.reserve = Math.max(budget.reserve, until);
    this.save();
  }

  check() {
    const minutes = Math.ceil((this.read().blocked - Date.now()) / 60_000);
    if (minutes > 0)
      throw new ObservationError(
        'limited',
        `GitHub has paused requests from this network. Try again in ${minutes} min, or open a recorded star in the Atlas.`,
      );
  }

  allowPreview(repo: string, automatic: boolean) {
    const budget = this.read();
    const now = Date.now();
    if (Math.max(budget.reserve, budget.blocked) > now) return false;
    const recent = budget.attempts.filter((a) => a.at > now - HOUR);
    if (recent.length >= PREVIEWS || recent.filter((a) => a.repo === repo).length >= 2)
      return false;
    if (automatic && recent.filter((a) => a.automatic).length >= AUTOMATIC) return false;
    budget.attempts = [...recent, { repo, at: now, automatic }];
    this.save();
    return true;
  }
}
