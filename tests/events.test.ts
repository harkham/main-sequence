import { describe, expect, it } from 'vitest';
import { buildLife } from '../src/core/life.ts';
import type { EventKind } from '../src/core/types.ts';
import { history, recorded, weeks } from './histories.ts';

const kinds = (life: ReturnType<typeof buildLife>) => life.events.map((e) => e.kind);
const find = (life: ReturnType<typeof buildLife>, kind: EventKind) =>
  life.events.find((e) => e.kind === kind);

describe('events', () => {
  it('leave enough time to read each of them', () => {
    for (const h of recorded) {
      const { events } = buildLife(h, { stopNow: true });
      for (let i = 1; i < events.length; i++) {
        const gap = (events[i]?.at ?? 0) - (events[i - 1]?.at ?? 0);
        expect(gap, h.repo).toBeGreaterThanOrEqual(2.6);
      }
    }
  });

  it('see a rewrite as a nova', () => {
    const additions = weeks(100, 200);
    const deletions = weeks(100, 0);
    deletions[60] = 6000;
    const life = buildLife(history(weeks(100, 5), { additions, deletions, hasLineStats: true }));
    expect(find(life, 'nova')).toMatchObject({ week: 60 });
    expect(find(life, 'nova')?.text).toContain('6,000 lines deleted');
    expect(find(life, 'nova')?.text).toContain('50% of the code');
  });

  it('cannot see a rewrite when GitHub does not count lines', () => {
    expect(kinds(buildLife(history(weeks(100, 200))))).not.toContain('nova');
  });

  it('see an unusual week as a flare', () => {
    const commits = weeks(100, 5);
    commits[50] = 60;
    expect(find(buildLife(history(commits)), 'flare')).toMatchObject({
      week: 50,
      text: expect.stringContaining('60 commits in one week'),
    });
  });

  it('notice a long silence', () => {
    const life = buildLife(history([...weeks(60, 5), ...weeks(40, 0), ...weeks(60, 5)]));
    expect(find(life, 'silence')?.text).toMatch(/^No commit for 9 months\./);
  });

  it('keep major versions, whatever the style of the tag', () => {
    const tags = [
      'v1.0.0',
      '2.0',
      '@someone/something@3.0.0',
      'release-4.0.0',
      'something-else@9.0.0',
      'v5.0.0-beta.1',
      '6.1.0',
      'v0.0.0',
    ];
    const releases = tags.map((tag, i) => ({ tag, week: 40 + i * 40 }));
    const life = buildLife(history(weeks(400, 5), { releases }));
    const titles = life.events.filter((e) => e.kind === 'release').map((e) => e.title);
    expect(titles).toEqual(['Version 1.0', 'Version 2.0', 'Version 3.0', 'Version 4.0']);
  });

  it('end with the collapse, and say why', () => {
    const life = buildLife(history(weeks(100, 5), { archived: true }));
    expect(life.events.at(-1)).toMatchObject({ kind: 'collapse' });
    expect(life.events.at(-1)?.text).toMatch(/^Archived\. .*Too light to explode/);
  });
});
