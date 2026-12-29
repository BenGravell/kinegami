import FitPlot from './FitPlot.jsx';

export default function PositionPlot({
  title,
  seconds,
  fitted,
  bounds,
  reference,
  progress,
  label,
}) {
  return (
    <figure className="fit-position-plot">
      <figcaption>{title}</figcaption>
      <FitPlot
        reference={reference}
        fitted={fitted}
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
