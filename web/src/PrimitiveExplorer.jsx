import { loadStoryJson } from './preloadStory.js';
import {
  now as storyNow,
  requestFrame as storyRequestFrame,
  cancelFrame as storyCancelFrame,
} from './storyClock.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import reportUrl from '../../data/models/action-primitives.json?url';
import histogram from '../../data/models/action-error-histogram.json';
import { compareActionModels } from './actionComparison.js';
import FitPlot from './FitPlot.jsx';
import { Grid, GridSpan } from '@astryxdesign/core/Grid';
import { cubicSlots } from './cubicBeats.js';

function useFitTransition(beat, models) {
  const target = useMemo(
    () => ({
      terms: models[beat].terms,
      error: models[beat].meanGap,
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

function ErrorHistogram({ beat, counts }) {
  const max = Math.max(...histogram.counts.flat());
  return (
    <figure className="fit-histogram">
      <figcaption>Position error across {histogram.windows.toLocaleString()} windows</figcaption>
      <svg
        viewBox={`0 0 ${counts.length * 20} 100`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Distribution of time-averaged position error. ${histogram.counts[beat].map((count, i) => `${histogram.edges_m[i]}${i === counts.length - 1 ? ' metres or more' : ` to ${histogram.edges_m[i + 1]} metres`}: ${count} windows`).join('; ')}.`}
      >
        {counts.map((count, i) => (
          <rect
            key={histogram.edges_m[i]}
            x={i * 20}
            y={100 - (count / max) * 100}
            width="18"
            height={(count / max) * 100}
          />
        ))}
      </svg>
      <p className="fit-histogram-axis">
        {histogram.edges_m.map((edge, i) => (
          <bdi key={edge}>
            {edge}
            {i === histogram.edges_m.length - 1 ? '+' : ''}
          </bdi>
        ))}
      </p>
    </figure>
  );
}

function plotBounds(layers, symmetric = false) {
  const points = layers.flat();
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const low = Math.min(0, ...ys);
  const high = Math.max(0, ...ys);
  if (symmetric) {
    const extent = Math.max(Math.abs(low), Math.abs(high)) * 1.06 || 1;
    const magnitude = 10 ** Math.floor(Math.log10(extent / 2));
    const step = [1, 2, 5, 10].find((n) => n * magnitude >= extent / 2) * magnitude;
    return [Math.min(...xs), -2 * step, Math.max(...xs), 2 * step];
  }
  const padding = (high - low || 1) * 0.06;
  return [Math.min(...xs), low - padding, Math.max(...xs), high + padding];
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

  const { family } = report.candidates[report.selected_index];
  const drive = report.examples.find((example) => example.id === 52175);
  const bank = report.banks[family];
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
    <section className="fit-scene" data-scene={scene.id} aria-label="Compare three action models">
      <header className="fit-scene-heading">
        {cubicSlots(scene.id).map((slot) => (
          <section
            key={slot.id}
            className="fit-scene-title"
            aria-hidden={!slot.active}
            style={
              slot.active
                ? {
                    opacity: transition.progress,
                    translate: `0 ${(1 - transition.progress) * 0.7}rem`,
                  }
                : undefined
            }
          >
            <p>{slot.model}</p>
            <h2>{slot.title}</h2>
          </section>
        ))}
      </header>
      <ul className="fit-legend" aria-label="Plot legend">
        <li>
          <i className="fit-key fit-key-reference" />
          Recorded actions
        </li>
        <li>
          <i className="fit-key fit-key-model" />
          Fitted actions
        </li>
      </ul>
      <section className="fit-charts" aria-label="Action and path charts">
        <Grid columns={2} gap={2}>
          {actionPlots.map(({ title, reference, curves, bounds }) => (
            <figure key={title}>
              <figcaption>{title}</figcaption>
              <FitPlot
                reference={reference}
                fitted={curves[beat]}
                progress={transition.progress}
                bounds={bounds}
                label={`${title} over ${seconds} seconds. Dashed is recorded, solid is the ${scene.model.toLowerCase()} fit.`}
              />
              <p className="fit-axis">
                <bdi>0 s</bdi>
                <bdi>{seconds} s</bdi>
              </p>
            </figure>
          ))}
          <GridSpan columns="full">
            <figure className="fit-position">
              <figcaption>Path</figcaption>
              <FitPlot
                reference={referencePath}
                fitted={model.path}
                progress={transition.progress}
                bounds={pathBounds}
                label={`Top-down view with the left axis stretched eightfold. Dashed is the rollout of recorded actions, solid is the rollout from the ${scene.model.toLowerCase()} fit. Orange lines connect corresponding poses. Time-averaged position error ${model.meanGap.toFixed(2)} metres.`}
                map
              />
            </figure>
          </GridSpan>
        </Grid>
      </section>
      <dl className="fit-metrics">
        <section>
          <dt>Coefficients</dt>
          <dd aria-label={String(model.terms)}>{Math.round(transition.terms)}</dd>
        </section>
        <section className="fit-error">
          <dt>Time-averaged position error</dt>
          <dd aria-label={`${model.meanGap.toFixed(2)} metres`}>{transition.error.toFixed(2)} m</dd>
        </section>
      </dl>
      <ErrorHistogram beat={beat} counts={transition.counts} />
    </section>
  );
}

export default function PrimitiveExplorer({
  scene,
  beat,
  autoplay,
  onAdvance,
  startPhaseProgress,
}) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    loadStoryJson(reportUrl)
      .then((data) => {
        if (!data.examples.some((example) => example.id === 52175)) {
          throw new Error('Could not load drive 52175.');
        }
        if (!controller.signal.aborted) setReport(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, []);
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
