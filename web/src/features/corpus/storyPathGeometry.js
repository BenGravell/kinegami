import { exemplarColors } from './exemplarPalette.js';

export function storyPathGeometry(catalog, representatives) {
  const { frames, positionScale } = catalog;
  return representatives.map((representative) => ({
    path: Array.from({ length: frames }, (_, frame) => [
      representative[frame * 2] * positionScale,
      representative[frame * 2 + 1] * positionScale,
    ]),
  }));
}

export function storyPathLegend(endpoints) {
  const colors = exemplarColors(endpoints.map((_, index) => index));
  return endpoints.map((point, index) => ({
    id: String(index),
    title: `(${point.map(Math.round).join(', ')}) m`,
    color: colors.get(String(index)),
  }));
}
