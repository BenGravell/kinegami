import { memo, useLayoutEffect, useRef, useState } from 'react';
import {
  cartesianViewport,
  drawCartesianGrid,
  trajectoryWidth,
} from '../../visualization/cartesianPlot.js';
import { mix } from '../../visualization/trajectoryPose.js';

export default memo(function ClusterTile({ track, hull, positionFrame, align, target }) {
  const { color, path, members, title, id, positionScale } = track;
  const canvas = useRef(null);
  const backdrop = useRef(null);
  const surface = useRef(null);
  const [dimensions, setDimensions] = useState(null);
  const ink = `rgb(${color.join(' ')})`;

  useLayoutEffect(() => {
    const element = canvas.current;
    const context = element.getContext('2d');
    let previousWidth;
    let previousHeight;
    function draw() {
      const { width, height } = surface.current.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      if (
        !pixelWidth ||
        !pixelHeight ||
        (width === previousWidth &&
          height === previousHeight &&
          element.width === pixelWidth &&
          element.height === pixelHeight)
      )
        return;
      previousWidth = width;
      previousHeight = height;
      const base = backdrop.current.getContext('2d');
      for (const layer of [base, context]) {
        layer.canvas.width = pixelWidth;
        layer.canvas.height = pixelHeight;
        layer.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      const viewport = cartesianViewport(positionFrame, width, height);
      const { scale, x0, y0 } = viewport;

      function trace(layer, points) {
        layer.beginPath();
        for (const [x, y] of points) layer.lineTo(x0 + x * scale, y0 - y * scale);
      }

      function traceRecorded(row) {
        context.beginPath();
        for (let j = 0; j < row.length; j += 2) {
          context.lineTo(
            x0 + row[j] * positionScale * scale,
            y0 - row[j + 1] * positionScale * scale,
          );
        }
      }

      for (const polygon of hull) {
        trace(base, polygon);
        base.fillStyle = 'rgb(110 120 130 / 16%)';
        base.fill();
      }
      drawCartesianGrid(base, positionFrame, viewport);
      context.strokeStyle = `rgb(${color.join(' ')} / 13%)`;
      context.lineWidth = trajectoryWidth(positionFrame, scale);
      const count = Math.min(members.length, 128);
      for (let i = 0; i < count; i++) {
        const row = members[Math.floor(((i + 0.5) * members.length) / count)];
        traceRecorded(row);
        context.stroke();
      }
      trace(context, path);
      context.strokeStyle = ink;
      context.lineWidth = trajectoryWidth(positionFrame, scale);
      context.stroke();
      setDimensions(viewport);
    }

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(surface.current);
    return () => observer.disconnect();
  }, [color, hull, ink, members, path, positionFrame, positionScale]);

  let transform;
  if (align && target && dimensions) {
    const zoom = mix(1, target.scale / dimensions.scale, align);
    const x0 = mix(dimensions.x0, target.x0, align) - dimensions.x0 * zoom;
    const y0 = mix(dimensions.y0, target.y0, align) - dimensions.y0 * zoom;
    transform = `translate(${x0}px, ${y0}px) scale(${zoom})`;
  }
  return (
    <figure className="corpus-plot corpus-cluster-tile">
      <figcaption className="group-label">
        <i aria-hidden="true" style={{ backgroundColor: ink }} />
        <bdi>{title}</bdi>
      </figcaption>
      <section className="corpus-plot-surface" ref={surface}>
        <section className="cluster-plot-plane" style={{ transform }}>
          <canvas
            ref={backdrop}
            aria-hidden="true"
            style={{ opacity: id === '0' ? 1 : 1 - align }}
          />
          <canvas
            ref={canvas}
            role="img"
            aria-label={`Path group ${Number(id) + 1}, ending at ${title}, within the hull of all recorded paths`}
          />
        </section>
      </section>
    </figure>
  );
});
