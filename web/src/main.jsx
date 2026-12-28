import { useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { themes, defaultThemeSlug } from './themes/instrument-theme';
import './themes/astryx-themes';
import App from './App';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import './global.css';

function Story() {
  useLayoutEffect(() => {
    document.getElementById('startup')?.remove();
  }, []);

  return (
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      <App />
    </Theme>
  );
}

async function mountStory() {
  if (document.readyState === 'loading') {
    await new Promise((resolve) =>
      document.addEventListener('DOMContentLoaded', resolve, { once: true }),
    );
  }
  // The startup screen has its own inline CSS. Wait for the app's styles before swapping it out.
  const styles = Array.from(document.querySelectorAll('link[data-app-styles][media="print"]'));
  await Promise.all(
    styles.map(async (link) => {
      if (!link.sheet) {
        await new Promise((resolve) => link.addEventListener('load', resolve, { once: true }));
      }
      link.media = 'all';
    }),
  );
  createRoot(document.getElementById('root')).render(<Story />);
}

mountStory();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const workers = navigator.serviceWorker;
  const firstVisit = !workers.controller;
  workers
    .register('./sw.js', { updateViaCache: 'none' })
    .then(async () => {
      if (!firstVisit) return;
      const registration = await workers.ready;
      const claimed = performance.now();
      const remember = (entries) => {
        const urls = entries
          .filter((entry) => entry.startTime <= claimed && !entry.workerStart)
          .map((entry) => entry.name);
        if (urls.length) registration.active?.postMessage({ type: 'cache-loaded-assets', urls });
      };
      // Buffered entries cover the initial scripts. Also catch downloads already
      // in flight when the worker took control, such as the planner chunk.
      const observer = new PerformanceObserver((list) => remember(list.getEntries()));
      observer.observe({ type: 'resource', buffered: true });
      setTimeout(() => observer.disconnect(), 60000);
    })
    .catch(() => {
      // The app also works with ordinary HTTP caching when storage is disabled.
    });
}
