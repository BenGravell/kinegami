import plotBounds from './plotBounds.js';
import useLagomDrive from './useLagomDrive.js';
import {
  now as storyNow,
  requestFrame as storyRequestFrame,
  cancelFrame as storyCancelFrame,
} from './storyClock.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import histogram from '../../data/models/action-error-histogram.json';
import { actionError } from './trajectoryErrors.js';
import { compareActionModels } from './actionComparison.js';
import FitScene from './FitScene.jsx';

function useFitTransition(beat, models) {
  const target = useMemo(
    () => ({
      terms: models[beat].terms,
      error: actionError(models[beat].terms),
      counts: histogram.counts[beat],
    }),
    [beat, models],
  );
  const [transition, setTransition] = useState(() => ({ ...target, beat, progress: 1 }));
  const visible = useRef(transition);

  useLayoutEffect(() => {
    const from = visible.current;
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
        terms: mix(from.terms, target.terms),
        error: mix(from.error, target.error),
        counts: target.counts.map((count, i) => mix(from.counts[i], count)),
      };
      visible.current = next;
      setTransition(next);
      if (linear < 1) frame = storyRequestFrame(update);
    }
    update(start);
    return () => storyCancelFrame(frame);
  }, [beat, target]);

  return { ...transition, progress: transition.beat === beat ? transition.progress : 0 };
}

function Experiment({ report, scene, beat, autoplay, onAdvance, startPhaseProgress }) {
  useEffect(() => {
    if (!autoplay) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) return;
    const duration = 5500;
    const stopProgress = startPhaseProgress('Comparing action models', duration);
    const start = storyNow();
    let timer;
    function tick(time) {
      if (time - start < duration) timer = storyRequestFrame(tick);
      else {
        stopProgress();
        onAdvance?.();
      }
    }
    timer = storyRequestFrame(tick);
    function stop() {
      storyCancelFrame(timer);
      stopProgress();
    }
    motion.addEventListener('change', stop);
    return () => {
      motion.removeEventListener('change', stop);
      stop();
    };
  }, [autoplay, beat, onAdvance, startPhaseProgress]);

  const { drive, bank } = report;
  const { models, actionPlots, pathBounds, referencePath } = useMemo(() => {
    const rate = report.sample_rate;
    const { models, referencePath } = compareActionModels(drive, bank, rate);
    const actionPlots = ['Acceleration (m/s²)', 'Curvature (m⁻¹)'].map((title, channel) => {
      const points = (values) => values.map((pair, t) => [t / rate, pair[channel]]);
      const reference = points(drive.actions);
      const curves = models.map(({ fitted }) => points(fitted));
      return {
        title,
        reference,
        curves,
        bounds: plotBounds([reference, ...curves], true),
      };
    });
    const pathBounds = plotBounds([referencePath, ...models.map(({ path }) => path)]);
    return { models, actionPlots, pathBounds, referencePath };
  }, [bank, drive, report.sample_rate]);
  const model = models[beat];
  const transition = useFitTransition(beat, models);
  const seconds = (report.frames - 1) / report.sample_rate;

  return (
    <FitScene
      id={scene.id}
      label={scene.model}
      referenceLabel="Recorded actions"
      seconds={seconds}
      actionPlots={actionPlots.map(({ curves, ...plot }) => ({ ...plot, fitted: curves[beat] }))}
      referencePath={referencePath}
      path={model.path}
      pathBounds={pathBounds}
      progress={transition.progress}
      metricLabel="Coefficients"
      metric={Math.round(transition.terms)}
      error={transition.error}
      counts={transition.counts}
      targetCounts={histogram.counts[beat]}
    />
  );
}

export default function PrimitiveExplorer({
  scene,
  beat,
  autoplay,
  onAdvance,
  startPhaseProgress,
}) {
  const { report, error } = useLagomDrive();
  if (error) return <p role="alert">{error}</p>;
  return report ? (
    <Experiment
      report={report}
      scene={scene}
      beat={beat}
      autoplay={autoplay}
      onAdvance={onAdvance}
      startPhaseProgress={startPhaseProgress}
    />
  ) : (
    <p role="status">Loading recorded drives…</p>
  );
}
