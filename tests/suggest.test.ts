import { describe, expect, it } from 'vitest';
import { type Known, searchTerms, suggest } from '../src/github/suggest.ts';

const known: Known[] = [
  { repo: 'react/react', formerly: 'facebook/react', note: 'White supergiant' },
  { repo: 'torvalds/linux', note: 'Black hole' },
  { repo: 'microsoft/vscode' },
  { repo: 'mrdoob/three.js' },
  { repo: 'angular/angular.js' },
  { repo: 'left-pad/left-pad' },
];
const values = (query: string, ...rest: [Parameters<typeof suggest>[2]?, string?]) =>
  suggest(query, known, ...rest).map(({ value }) => value);

describe('suggestions', () => {
  it('show everything there is to try before anything is typed', () => {
    expect(values('')).toEqual(known.map(({ repo }) => repo));
    expect(values('', undefined, 'React/React')).not.toContain('react/react');
  });

  it('forgive punctuation, case, and missing letters', () => {
    expect(values('ThreeJS')).toEqual(['mrdoob/three.js']);
    expect(values('leftpad')).toEqual(['left-pad/left-pad']);
    expect(values('pad')).toEqual(['left-pad/left-pad']);
    expect(values('vscd')).toEqual(['microsoft/vscode']);
    expect(values('nothing at all')).toEqual([]);
  });

  it('find a repository by its owner, its old name or its address', () => {
    expect(values('torv')).toEqual(['torvalds/linux']);
    expect(values('linux torvalds')).toEqual(['torvalds/linux']);
    expect(values('micro/vs')).toEqual(['microsoft/vscode']);
    expect(values('facebook/re')).toEqual(['react/react']);
    expect(values('https://github.com/mrdoob/three.js/issues')).toEqual(['mrdoob/three.js']);
  });

  it('put what GitHub finds after close names, before loose ones, and only once', () => {
    const found = {
      repos: [{ repo: 'Microsoft/VSCode' }, { repo: 'some/vscd' }],
      owners: ['vscd-fan', 'VSCD'],
    };
    expect(values('vscd', found)).toEqual(['VSCD', 'Microsoft/VSCode', 'some/vscd', 'vscd-fan']);
    expect(values('vscode', found)[0]).toBe('microsoft/vscode');
  });

  it('ask GitHub for a name, for the repositories of an owner, or for a few words', () => {
    expect(searchTerms('v')).toBeNull();
    expect(searchTerms('vue')).toBe('vue in:name');
    expect(searchTerms('vercel/')).toBe('user:vercel');
    expect(searchTerms('vercel/nex')).toBe('nex in:name user:vercel');
    expect(searchTerms('visual studio code')).toBe('visual studio code');
  });
});
