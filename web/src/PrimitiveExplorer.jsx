import { loadStoryJson } from './preloadStory.js';
import {
  now as storyNow,
  requestFrame as storyRequestFrame,
  cancelFrame as storyCancelFrame,
} from './storyClock.js';
import { useEffect, useMemo, useState } from 'react';
import reportUrl from '../../data/models/action-primitives.json?url';
import histogram from '../../data/models/action-error-histogram.json';
import { compareActionModels } from './actionComparison.js';
import FitPlot from './FitPlot.jsx';

function ErrorHistogram({ beat }) {
  const counts = histogram.counts[beat];
  const max = Math.max(...histogram.counts.flat());
  return (
    <figure className="fit-histogram">
      <figcaption>Position error across {histogram.windows.toLocaleString()} windows</figcaption>
      <svg
        viewBox="0 0 420 100"
        preserveAspectRatio="none"
        role="img"
        aria-label={`Distribution of time-averaged position error. ${counts.map((count, i) => `${histogram.edges_m[i]}${i === counts.length - 1 ? ' metres or more' : ` to ${histogram.edges_m[i + 1]} metres`}: ${count} windows`).join('; ')}.`}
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
        <bdi>0 m</bdi>
        <bdi>0.5 m</bdi>
        <bdi>1 m+</bdi>
      </p>
      <p className="fit-histogram-note">
        0.05 m bins; last bar is 1 m and above. Shared scale: 0–100% of windows.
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
  const seconds = (report.frames - 1) / report.sample_rate;

  return (
    <section className="fit-scene" data-scene={scene.id} aria-label="Compare three action models">
      <header className="fit-scene-heading">
        <section key={scene.id} className="fit-scene-title" aria-live="polite" aria-atomic="true">
          <p>{scene.model}</p>
          <h2>{scene.title}</h2>
        </section>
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
      <section className="fit-actions" aria-label={`Actions over ${seconds} seconds`}>
        {actionPlots.map(({ title, reference, curves, bounds }) => (
          <figure key={title}>
            <figcaption>{title}</figcaption>
            <FitPlot
              reference={reference}
              fitted={curves[beat]}
              bounds={bounds}
              label={`${title} over ${seconds} seconds. Dashed is recorded, solid is the ${scene.model.toLowerCase()} fit.`}
            />
            <p className="fit-axis">
              <bdi>0 s</bdi>
              <bdi>{seconds} s</bdi>
            </p>
          </figure>
        ))}
      </section>
      <figure className="fit-position">
        <figcaption>Path</figcaption>
        <FitPlot
          reference={referencePath}
          fitted={model.path}
          bounds={pathBounds}
          label={`Top-down view with the left axis stretched eightfold. Dashed is the rollout of recorded actions, solid is the rollout from the ${scene.model.toLowerCase()} fit. Orange lines connect corresponding poses. Time-averaged position error ${model.meanGap.toFixed(2)} metres.`}
          map
        />
      </figure>
      <dl className="fit-metrics">
        <section>
          <dt>Coefficients</dt>
          <dd>{model.terms}</dd>
        </section>
        <section className="fit-error">
          <dt>Time-averaged position error</dt>
          <dd>{model.meanGap.toFixed(2)} m</dd>
        </section>
      </dl>
      <ErrorHistogram beat={beat} />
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
