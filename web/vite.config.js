import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, searchForWorkspaceRoot } from 'vite';
import react from '@vitejs/plugin-react';
import { storyCorpusAssets } from './storyCorpusAssets.js';

const serviceWorker = {
  name: 'production-asset-cache',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    const assets = Object.keys(bundle)
      .filter((name) => name.startsWith('assets/'))
      .sort();
    const worker = readFileSync(new URL('./src/serviceWorker.js', import.meta.url), 'utf8');
    const html = bundle['index.html'].source;
    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: 'self.build = ' + JSON.stringify({ assets, html }) + ';\n' + worker,
    });
  },
};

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
      serviceWorker,
      storyCorpusAssets(command === 'build' ? new URL('../data/corpus/', import.meta.url) : null),
    ],
    resolve: { conditions: ['visgl:webgl-only', 'module', 'browser', 'development|production'] },
    // Keep Journey's worker URLs and tile globs visible to Vite in development.
    // Prebundle Pixi separately so its CommonJS dependencies get ESM interop.
    optimizeDeps: { exclude: ['journey'], include: ['pixi.js'] },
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
