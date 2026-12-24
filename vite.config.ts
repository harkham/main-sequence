import { execSync } from 'node:child_process';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import manifest from './package.json' with { type: 'json' };
import { parseRepo } from './src/github/client.ts';

const git = (command: string) => {
  try {
    return execSync(`git ${command}`, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return '';
  }
};
// The release workflow can check out a newer tag than the push that triggered it.
const commit = (git('rev-parse HEAD') || process.env.GITHUB_SHA || '').slice(0, 7);
const repository = process.env.GITHUB_REPOSITORY ?? parseRepo(git('remote get-url origin'));

/** Link previews need absolute addresses, which only the deployment knows. */
function socialTags(site: string | undefined): Plugin {
  return {
    name: 'social-tags',
    transformIndexHtml: () => {
      if (!site) return [];
      const base = site.endsWith('/') ? site : `${site}/`;
      const tags = {
        'og:type': 'website',
        'og:url': base,
        'og:title': 'Main Sequence – Every repository is a star',
        'og:description': manifest.description,
        'og:image': `${base}social.jpg`,
        'twitter:card': 'summary_large_image',
      };
      return Object.entries(tags).map(([property, content]) => ({
        tag: 'meta',
        attrs: { [property.startsWith('twitter') ? 'name' : 'property']: property, content },
        injectTo: 'head' as const,
      }));
    },
  };
}

export default defineConfig({
  // Relative URLs: the build can be served from any folder.
  base: './',
  plugins: [react(), socialTags(process.env.SITE_URL)],
  define: {
    __VERSION__: JSON.stringify(manifest.version),
    __COMMIT__: JSON.stringify(commit),
    __SOURCE__: JSON.stringify(repository ? `https://github.com/${repository}` : ''),
    __AUTHOR__: JSON.stringify(manifest.author),
  },
  worker: { format: 'es' },
  build: { target: 'es2023', chunkSizeWarningLimit: 700 },
  test: { include: ['tests/**/*.test.ts'] },
});
