import { useId, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Popover } from '@astryxdesign/core/Popover';

const images = import.meta.glob('../../assets/coverage/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

const forwardTicks = [0, 20, 40, 60, 80];
const lateralTicks = [-10, 0, 10, 20, 30];
const plotX = (metres) => 38 + metres * 4.5;
const plotY = (metres) => 169 - metres * 4.5;
const percent = (fraction) => (fraction * 100).toFixed(1) + '%';
export default function RolloutCoverage({ size, score, errorThreshold }) {
  const titleId = useId();
  const [notesOpen, setNotesOpen] = useState(false);
  const image = images[`../../assets/coverage/${size}.png`];

  return (
    <figure className="rollout-coverage" aria-labelledby={titleId}>
      <figcaption className="rollout-coverage-heading">
        <h2 id={titleId}>
          Corpus coverage <strong role="status">{percent(score.coverage)}</strong>
          <Popover
            label="How coverage is measured"
            isOpen={notesOpen}
            onOpenChange={setNotesOpen}
            width="32rem"
            content={
              <section className="coverage-notes">
                <p>
                  Each dot marks a five-second endpoint from the full corpus. Coverage uses every
                  fitted window at its recorded initial speed.
                </p>
                <p>
                  To count as a close match, a candidate’s position error must be below{' '}
                  {errorThreshold} m at every sample in the window. The reference comes from
                  simulating the actions inferred from the drive.
                </p>
                <Button label="Close" variant="secondary" onClick={() => setNotesOpen(false)} />
              </section>
            }
          >
            <Button
              label="Coverage method"
              tooltip="Coverage method"
              variant="ghost"
              size="sm"
              isIconOnly
              icon={
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
                  <path
                    d="M9.8 9.2a2.3 2.3 0 1 1 3.5 2c-.9.5-1.3 1-1.3 2"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                  <circle cx="12" cy="16.5" r=".9" fill="currentColor" />
                </svg>
              }
            />
          </Popover>
        </h2>
      </figcaption>
      <svg
        className="rollout-coverage-plot"
        viewBox="0 0 453 249"
        role="img"
        aria-label="Reference endpoints by forward and lateral displacement. Positive lateral distance is to the left of the initial heading. Accent points are matches; muted points are not matches."
      >
        <g className="rollout-coverage-grid">
          {forwardTicks.map((tick) => (
            <path key={tick} d={`M${plotX(tick)} 16 V${plotY(-10)}`} />
          ))}
          {lateralTicks.map((tick) => (
            <path
              key={tick}
              d={`M${plotX(0)} ${plotY(tick)} H${plotX(90)}`}
              className={tick === 0 ? 'rollout-coverage-origin' : undefined}
            />
          ))}
        </g>
        <image href={image} x="0" y="0" width="453" height="249" />
        <g className="rollout-coverage-axis">
          {forwardTicks.map((tick) => (
            <text key={tick} x={plotX(tick)} y="229" textAnchor="middle">
              {tick}
            </text>
          ))}
          {lateralTicks.map((tick) => (
            <text key={tick} x="32" y={plotY(tick)} textAnchor="end" dominantBaseline="middle">
              {tick}
            </text>
          ))}
          <text x="240" y="245" textAnchor="middle">
            Forward (m)
          </text>
          <text transform="translate(11 115) rotate(-90)" textAnchor="middle">
            Left (m)
          </text>
        </g>
        <g className="rollout-coverage-legend" transform="translate(346 20)">
          <rect width="93" height="42" rx="3" />
          <circle className="rollout-coverage-hit-key" cx="10" cy="13" r="2" />
          <text x="19" y="13" dominantBaseline="middle">
            Match
          </text>
          <circle className="rollout-coverage-miss-key" cx="10" cy="30" r="2" />
          <text x="19" y="30" dominantBaseline="middle">
            No match
          </text>
        </g>
      </svg>
    </figure>
  );
}
