import { loadStoryJson } from './preloadStory.js';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FileJson, FileText } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Selector } from '@astryxdesign/core/Selector';
import { Slider } from '@astryxdesign/core/Slider';
import continuousUrl from '../../data/models/continuous-speed-bank.json?url';
import readmeUrl from '../../data/models/continuous-speed-bank-README.md?url';
import { continuousSpeedCoefficients } from './continuousSpeed.js';
import { rolloutCoefficients } from './rollout.js';
import { trajectoryHeadings, trajectoryPose } from './trajectoryPose.js';
import { carLength, carSprite, carWidth } from './carSprite.js';
import RolloutCoverage from './RolloutCoverage.jsx';

// Cover all available candidate counts and starting speeds on the same scale.
const plotBounds = [-30, -40, 170, 50];

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
      <path
        d="M12 3v12m-4-4 4 4 4-4M5 17v3h14v-3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ActionBundle() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function downloadBundle() {
    setBusy(true);
    setError('');
    try {
      const [{ default: JSZip }, ...responses] = await Promise.all([
        import('jszip'),
        fetch(continuousUrl),
        fetch(readmeUrl),
      ]);
      if (responses.some((response) => !response.ok))
        throw new Error('Could not load bundle files.');
      const [json, readme] = await Promise.all(responses.map((response) => response.arrayBuffer()));
      const zip = new JSZip();
      zip.file('continuous-speed-bank.json', json);
      zip.file('README.md', readme);
      const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'continuous-speed-action-bundle.zip';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      setError('Unable to generate the ZIP. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card
      className="candidate-links"
      role="region"
      aria-labelledby="action-bundle-title"
      padding={2}
    >
      <h3 id="action-bundle-title">Download Action Bundle</h3>
      <ul className="bundle-files">
        <li>
          <FileJson aria-hidden="true" size={18} />
          <span>
            <strong>continuous-speed-bank.json</strong> — candidate action data
          </span>
        </li>
        <li>
          <FileText aria-hidden="true" size={18} />
          <span>
            <strong>README.md</strong> — format and usage guide
          </span>
        </li>
      </ul>
      <Button
        label={busy ? 'Generating ZIP…' : 'Download ZIP'}
        icon={<DownloadIcon />}
        onClick={downloadBundle}
        isLoading={busy}
      />
      <p>Generated locally in your browser. No executable files.</p>
      {error && <p role="alert">{error}</p>}
    </Card>
  );
}

function project(bank, coefficients, initialSpeed) {
  return coefficients.map((row) => {
    const result = rolloutCoefficients(bank, row, initialSpeed);
    const points = result.points.map(([x, y]) => [x, -y]);
    return {
      points,
      headings: trajectoryHeadings(points),
      d: `M ${points.map(([px, py]) => `${px.toFixed(3)},${py.toFixed(3)}`).join(' L ')}`,
    };
  });
}

function MovingCandidates({ paths, duration }) {
  const motionRef = useRef(null);
  const startRef = useRef();
  useLayoutEffect(() => {
    const element = motionRef.current;
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
    let frame;
    let visible = false;
    function render(now) {
      if (startRef.current === undefined) startRef.current = now;
      const progress = ((now - startRef.current) / (duration * 1000)) % 1;
      paths.forEach(({ points, headings }, index) => {
        const [x, y, angle] = trajectoryPose(points, headings, progress * (points.length - 1));
        element.children[index].setAttribute(
          'transform',
          `translate(${x} ${y}) rotate(${(angle * 180) / Math.PI})`,
        );
      });
    }
    function tick(now) {
      render(now);
      frame = requestAnimationFrame(tick);
    }
    function update() {
      cancelAnimationFrame(frame);
      if (visible && motion.matches) frame = requestAnimationFrame(tick);
    }
    if (startRef.current !== undefined && motion.matches) render(performance.now());
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(element.ownerSVGElement);
    motion.addEventListener('change', update);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener('change', update);
    };
  }, [paths, duration]);
  return (
    <g ref={motionRef}>
      {paths.map(({ points, headings }, index) => (
        <g
          key={index}
          transform={`translate(${points[0][0]} ${points[0][1]}) rotate(${(headings[0] * 180) / Math.PI})`}
        >
          <g
            transform={`scale(${carLength / carSprite.width} ${carWidth / carSprite.height}) translate(${-carSprite.width} ${-carSprite.height / 2})`}
          >
            <rect
              width={carSprite.width}
              height={carSprite.height}
              rx={carSprite.bodyRadius}
              fill="var(--color-text-accent)"
            />
            <rect
              x={carSprite.windowX}
              y={carSprite.windowY}
              width={carSprite.windowWidth}
              height={carSprite.windowHeight}
              rx={carSprite.windowRadius}
              fill="white"
              fillOpacity="0.65"
            />
          </g>
        </g>
      ))}
    </g>
  );
}

function Dictionary({ bank }) {
  const levels = [...bank.levels].sort((a, b) => a - b);
  const [count, setCount] = useState(levels.includes(128) ? 128 : levels[levels.length - 1]);
  const [speed, setSpeed] = useState(8);
  const clipId = useId();
  const coverageNotesId = useId();
  const coefficients = useMemo(
    () => continuousSpeedCoefficients(bank, speed, count),
    [bank, speed, count],
  );
  const paths = useMemo(
    () =>
      project(bank, coefficients, speed).filter(({ points }) => points[points.length - 1][1] <= 0),
    [bank, coefficients, speed],
  );
  const duration = (bank.frames - 1) / bank.sample_rate_hz;
  const score = bank.coverage_scores[count];
  return (
    <section className="primitive-panel" aria-label="Candidate paths and corpus coverage">
      <section className="candidate-count">
        <Selector
          label="Number of candidates"
          isLabelHidden
          size="md"
          presentation="adaptive"
          value={String(count)}
          options={levels.map((n) => ({
            value: String(n),
            label: `${n} ${n === 1 ? 'candidate' : 'candidates'}`,
          }))}
          onChange={(v) => setCount(Number(v))}
        />
      </section>
      <RolloutCoverage size={count} score={score} notesId={coverageNotesId} />
      <section className="candidate-speed">
        <section className="playback-slider">
          <Slider
            label="Initial speed"
            min={0}
            max={20}
            step={2}
            value={speed}
            onChange={setSpeed}
            valueDisplay="none"
            formatValue={(v) => v + ' m/s'}
          />
        </section>
        <output className="playback-time candidate-speed-value">{speed} m/s</output>
      </section>
      <figure className="bank-plot">
        <svg
          role="img"
          aria-label="Candidate paths ending on the left, viewed from above"
          viewBox={plotBounds.join(' ')}
          preserveAspectRatio="xMidYMid meet"
        >
          <defs>
            <clipPath id={clipId}>
              <rect
                x={plotBounds[0]}
                y={plotBounds[1]}
                width={plotBounds[2]}
                height={plotBounds[3]}
              />
            </clipPath>
            <pattern id="bank-grid" width="10" height="10" patternUnits="userSpaceOnUse">
              <path
                d="M 0 10 V 0 H 10"
                fill="none"
                stroke="var(--color-border)"
                vectorEffect="non-scaling-stroke"
              />
            </pattern>
          </defs>
          <rect
            x={plotBounds[0]}
            y={plotBounds[1]}
            width={plotBounds[2]}
            height={plotBounds[3]}
            fill="url(#bank-grid)"
          />
          <g clipPath={`url(#${clipId})`}>
            {paths.map((path, i) => (
              <path
                key={i}
                d={path.d}
                stroke="var(--color-text-secondary)"
                opacity={count > 64 ? 0.16 : 0.4}
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
          <circle cx="0" cy="0" r=".45" fill="currentColor" />
          <g className="bank-motion" clipPath={`url(#${clipId})`}>
            <MovingCandidates paths={paths} duration={duration} />
          </g>
        </svg>
      </figure>
      <ActionBundle />
      <section
        className="coverage-notes"
        id={coverageNotesId}
        popover="auto"
        aria-label="How coverage is measured"
      >
        <p>
          Each dot marks a five-second endpoint from the full corpus. Coverage uses every fitted
          window at its recorded initial speed.
        </p>
        <p>
          To count as a close match, a candidate’s position error must be below{' '}
          {bank.max_path_error_threshold_m} m at every sample in the window. The reference comes
          from simulating the actions inferred from the drive.
        </p>
        <button type="button" popoverTarget={coverageNotesId} popoverTargetAction="hide">
          Close
        </button>
      </section>
    </section>
  );
}

export default function RolloutDictionary() {
  const [bank, setBank] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    loadStoryJson(continuousUrl)
      .then((data) => {
        if (!controller.signal.aborted) setBank(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, []);
  if (error) return <p role="alert">{error}</p>;
  return bank ? <Dictionary bank={bank} /> : <p role="status">Loading candidate paths…</p>;
}
