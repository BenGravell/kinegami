import { guppyColor } from '../../colormaps/guppy.js';

// Nearest rendered Guppy color to the instrument theme's #EC4201 accent (CIEDE2000).
const lowCostPosition = 0.881;
const eliteCutoffPosition = 0.5;
const highCostPosition = 0.15;

export function candidateCostColors(paths, worstEliteScore) {
  if (!paths.length) return new Map();
  const scores = paths.map((path) => path.score).sort((a, b) => b - a);
  const bestScore = scores[0];
  const worstScore = scores.at(-1);
  const logRange = Math.log1p(bestScore - worstScore);
  const fractions = new Map();
  for (let first = 0; first < scores.length;) {
    let end = first + 1;
    while (end < scores.length && scores[end] === scores[first]) end++;
    const percentile = scores.length > 1 ? (first + end - 1) / (2 * (scores.length - 1)) : 0;
    const logCost = logRange ? Math.log1p(bestScore - scores[first]) / logRange : 0;
    fractions.set(scores[first], (percentile + logCost) / 2);
    first = end;
  }

  // Stretch each side of the elite cutoff independently, retaining the rank/log-cost blend.
  // Tied scores share their color, with the elite cutoff taking priority at a tied endpoint.
  const bestFraction = fractions.get(bestScore);
  const eliteFraction = fractions.get(worstEliteScore);
  const worstFraction = fractions.get(worstScore);
  const colors = new Map();
  for (const [score, fraction] of fractions) {
    let position = eliteCutoffPosition;
    if (fraction < eliteFraction) {
      const progress = (fraction - bestFraction) / (eliteFraction - bestFraction);
      position = lowCostPosition + (eliteCutoffPosition - lowCostPosition) * progress;
    } else if (fraction > eliteFraction) {
      const progress = (fraction - eliteFraction) / (worstFraction - eliteFraction);
      position = eliteCutoffPosition + (highCostPosition - eliteCutoffPosition) * progress;
    }
    colors.set(score, guppyColor(position));
  }
  return colors;
}
