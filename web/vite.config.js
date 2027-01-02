import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, searchForWorkspaceRoot } from 'vite';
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

export default defineConfig(({ command, mode }) => {
  // Opt in for cross-repo profiling. CI and normal installs use the locked archive.
  const local = loadEnv(mode, process.cwd(), 'JOURNEY_').JOURNEY_LOCAL === '1';
  const journey = new URL('../../journey/', import.meta.url);
  const manifest = local
    ? JSON.parse(readFileSync(new URL('package.json', journey), 'utf8'))
    : null;
  const alias = manifest
    ? Object.entries(manifest.exports)
        .filter(([name]) => name.startsWith('./'))
        .map(([name, path]) => ({
          find: 'journey' + name.slice(1),
          replacement: fileURLToPath(new URL(path, journey)),
        }))
    : [];
  return {
    base: './',
    plugins: [
      react(),
      nonBlockingStyles,
      serviceWorker,
      storyCorpusAssets(command === 'build' ? new URL('../data/corpus/', import.meta.url) : null),
    ],
    resolve: {
      alias,
      dedupe: manifest ? Object.keys(manifest.dependencies) : [],
      conditions: ['visgl:webgl-only', 'module', 'browser', 'development|production'],
    },
    // Keep Journey's worker URLs and tile globs visible to Vite in development.
    // Prebundle Pixi separately so its CommonJS dependencies get ESM interop.
    optimizeDeps: { exclude: ['journey'], include: ['pixi.js'] },
    publicDir: false,
    server: {
      fs: {
        allow: [
          searchForWorkspaceRoot(process.cwd()),
          ...(local ? [fileURLToPath(journey)] : []),
          fileURLToPath(new URL('../assets/fonts', import.meta.url)),
        ],
      },
    },
    build: { target: 'esnext' },
  };
});
