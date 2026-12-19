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
