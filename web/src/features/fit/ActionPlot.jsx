import FitPlot from './FitPlot.jsx';

const emptyReference = [];

export default function ActionPlot({
  title,
  seconds,
  fitted,
  bounds,
  reference = emptyReference,
  frame,
  progress,
  label,
}) {
  return (
    <figure className="fit-action-plot">
      <figcaption>{title}</figcaption>
      <FitPlot
        reference={reference}
        fitted={fitted}
        frame={frame}
        progress={progress}
        bounds={bounds}
        label={label}
      />
      <p className="fit-axis">
        <bdi>0 s</bdi>
        <bdi>{seconds} s</bdi>
      </p>
    </figure>
  );
}
