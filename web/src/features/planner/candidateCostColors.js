import { guppyColor } from '../../colormaps/guppy.js';

// Nearest rendered Guppy color to the instrument theme's #EC4201 accent (CIEDE2000).
const lowCostPosition = 0.881;
const cutoffPosition = 0.5;
const highCostPosition = 0.15;

export function candidateCostColors(paths) {
  const infeasibleColor = guppyColor(highCostPosition);
  const scores = paths
    .filter((path) => path.safetyFeasible)
    .map((path) => path.score)
    .sort((a, b) => b - a);
  if (!scores.length) return new Map(paths.map((path) => [path, infeasibleColor]));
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

  // Stretch each side of an interior cutoff independently. Always span the
  // cropped range when feasible scores differ, including when the cutoff is an endpoint.
  const bestFraction = fractions.get(bestScore);
  const cutoffFraction = fractions.get(scores[63]);
  const worstFraction = fractions.get(worstScore);
  const interiorCutoff = cutoffFraction > bestFraction && cutoffFraction < worstFraction;
  const scoreColors = new Map();
  for (const [score, fraction] of fractions) {
    let position = lowCostPosition;
    if (interiorCutoff && fraction <= cutoffFraction) {
      const progress = (fraction - bestFraction) / (cutoffFraction - bestFraction);
      position = lowCostPosition + (cutoffPosition - lowCostPosition) * progress;
    } else if (interiorCutoff) {
      const progress = (fraction - cutoffFraction) / (worstFraction - cutoffFraction);
      position = cutoffPosition + (highCostPosition - cutoffPosition) * progress;
    } else if (worstFraction > bestFraction) {
      const progress = (fraction - bestFraction) / (worstFraction - bestFraction);
      position = lowCostPosition + (highCostPosition - lowCostPosition) * progress;
    }
    scoreColors.set(score, guppyColor(position));
  }
  return new Map(
    paths.map((path) => [
      path,
      path.safetyFeasible ? scoreColors.get(path.score) : infeasibleColor,
    ]),
  );
}
