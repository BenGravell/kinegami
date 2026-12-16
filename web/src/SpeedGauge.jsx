export default function SpeedGauge({ value, max }) {
  const speedFraction = Math.max(0, Math.min(1, Math.abs(value) / max));
  const speedAngle = ((135 + speedFraction * 270) * Math.PI) / 180;
  return (
    <svg className="highway-speed-gauge" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="19" fill="white" />
      <circle className="highway-speed-track" cx="24" cy="24" r="19" pathLength="100" />
      <circle
        className="highway-speed-fill"
        cx="24"
        cy="24"
        r="19"
        pathLength="100"
        strokeDasharray={`${speedFraction * 75} 100`}
      />
      {Array.from({ length: Math.floor(max / 5) + 1 }, (_, index) => {
        const angle = ((135 + ((index * 5) / max) * 270) * Math.PI) / 180;
        return (
          <line
            key={index}
            x1={24 + 14 * Math.cos(angle)}
            y1={24 + 14 * Math.sin(angle)}
            x2={24 + 16 * Math.cos(angle)}
            y2={24 + 16 * Math.sin(angle)}
            stroke="currentColor"
            strokeWidth="1"
          />
        );
      })}
      <line
        x1="24"
        y1="24"
        x2={24 + 19 * Math.cos(speedAngle)}
        y2={24 + 19 * Math.sin(speedAngle)}
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <circle cx="24" cy="24" r="2" fill="currentColor" />
    </svg>
  );
}
