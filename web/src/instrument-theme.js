import { defineTheme } from '@astryxdesign/core/theme';
import { themes as baseThemes } from './astryx-themes';
const neutralTheme = baseThemes.neutral;

export const themes = {
  instrument: defineTheme({
    ...neutralTheme,
    name: 'instrument',
    __built: false,
    tokens: {
      ...neutralTheme.tokens,
      '--font-family-body': '"Atkinson Hyperlegible Next", sans-serif',
      '--font-family-heading': '"Amarna", sans-serif',
      '--font-family-mono': '"Atkinson Hyperlegible Mono", monospace',
      '--color-background-body': '#D9D9D9',
      '--color-background-surface': '#FFFFFF',
      '--color-background-muted': '#D9D9D9',
      '--color-background-popover': '#FFFFFF',
      '--color-text-primary': '#1F1F1F',
      '--color-text-secondary': '#525252',
      '--color-text-accent': '#EC4201',
      '--color-story-action': '#C43800',
      '--color-fit-linear': '#26596A',
      '--color-fit-complex': '#903B5F',
      '--color-accent': '#1F1F1F',
      '--color-on-accent': '#FFFFFF',
      '--color-border': '#A8A8A8',
      '--color-border-emphasized': '#1F1F1F',
      '--radius-element': '2px',
      '--radius-container': '3px',
    },
  }),
};
export const defaultThemeSlug = 'instrument';
