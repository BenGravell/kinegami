import { fileURLToPath } from 'node:url';
import { defineConfig, searchForWorkspaceRoot } from 'vite';
import react from '@vitejs/plugin-react';
import { storyCorpusAssets } from './storyCorpusAssets.js';

const nonBlockingStyles = {
  name: 'non-blocking-app-styles',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      return html.replace(
        /<link\b(?=[^>]*\brel="stylesheet")/g,
        '<link data-app-styles media="print"',
      );
    },
  },
};

export default defineConfig(({ command }) => {
  return {
    base: './',
    plugins: [
      react(),
      nonBlockingStyles,
      storyCorpusAssets(command === 'build' ? new URL('../data/corpus/', import.meta.url) : null),
    ],
    resolve: { conditions: ['visgl:webgl-only', 'module', 'browser', 'development|production'] },
    publicDir: false,
    server: {
      fs: {
        allow: [
          searchForWorkspaceRoot(process.cwd()),
          fileURLToPath(new URL('../assets/fonts', import.meta.url)),
        ],
      },
    },
    build: { target: 'esnext' },
  };
});
