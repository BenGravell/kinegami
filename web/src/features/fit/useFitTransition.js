import { useLayoutEffect, useRef, useState } from 'react';
import {
  now as storyNow,
  requestFrame as storyRequestFrame,
  cancelFrame as storyCancelFrame,
} from '../../story/storyClock.js';

export default function useFitTransition(beat, { terms, error, counts, jerk, jerkCounts, path }) {
  const [transition, setTransition] = useState(() => ({
    terms,
    error,
    counts,
    jerk,
    jerkCounts,
    path,
    beat,
    progress: 1,
  }));
  const visible = useRef(transition);

  useLayoutEffect(() => {
    const from = visible.current;
    if (from.beat === beat && from.progress === 1) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame;
    const start = storyNow();
    function update(time) {
      const linear = reduced.matches ? 1 : Math.min(1, Math.max(0, (time - start) / 840));
      const progress = 1 - (1 - linear) ** 3;
      const mix = (a, b) => a + (b - a) * progress;
      const next = {
        beat,
        progress,
        terms: mix(from.terms, terms),
        error: mix(from.error, error),
        counts: counts.map((count, i) => mix(from.counts[i], count)),
        jerk: jerk === undefined ? undefined : mix(from.jerk, jerk),
        jerkCounts: jerkCounts?.map((count, i) => mix(from.jerkCounts[i], count)),
        // Keep the scrubber's gap on the moving curve, even if a transition is interrupted.
        path:
          progress === 1
            ? path
            : path?.map(([x, y], i) => [mix(from.path[i][0], x), mix(from.path[i][1], y)]),
      };
      visible.current = next;
      setTransition(next);
      if (linear < 1) frame = storyRequestFrame(update);
    }
    update(start);
    return () => storyCancelFrame(frame);
  }, [beat, terms, error, counts, jerk, jerkCounts, path]);

  return { ...transition, progress: transition.beat === beat ? transition.progress : 0 };
}
