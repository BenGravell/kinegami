import { useMemo } from 'react';
import {
  cartesianFrame,
  drawPathBackdrop,
  trajectoryWidth,
  upwardViewport,
} from '../../visualization/cartesianPlot.js';
import { drawVehicle, strokePath } from '../../visualization/trajectoryDrawing.js';
import { ease, trajectoryHeadings, trajectoryPose } from '../../visualization/trajectoryPose.js';
import useSceneCanvas from '../../visualization/useSceneCanvas.js';
import { storyPathLegend } from './storyPathGeometry.js';

export default function ClusterPlots({ catalog, clusters, frame, playbackControls, opening }) {
  const bounds = useMemo(() => cartesianFrame(catalog.bounds, catalog.positionScale), [catalog]);
  const tracks = useMemo(() => {
    const legend = storyPathLegend(clusters.map(({ path }) => path.at(-1)));
    return clusters.map(({ path }, index) => ({
      path,
      headings: trajectoryHeadings(path),
      color: `rgb(${legend[index].color.join(' ')})`,
    }));
  }, [clusters]);
  const canvas = useSceneCanvas((context, colors, width, height) => {
    const view = upwardViewport(bounds, width, height, 0.94);
    const { x0, y0, scale } = view;
    drawPathBackdrop(context, colors, catalog, view, width, height);
    context.save();
    context.translate(x0, y0);
    context.transform(0, -scale, -scale, 0, 0, 0);
    for (const { path, color } of tracks) {
      strokePath(context, path, color, trajectoryWidth(bounds, 1));
    }
    const poses = tracks.map(({ path, headings }) => trajectoryPose(path, headings, frame));
    poses.forEach(([x, y, heading], index) => {
      const overlap = poses.reduce(
        (sum, [otherX, otherY], other) =>
          other === index ? sum : sum + 1 - ease(0, 3.5, Math.hypot(x - otherX, y - otherY)),
        0,
      );
      drawVehicle(context, x, y, heading, colors, {
        body: tracks[index].color,
        opacity: 1 / (1 + overlap * 0.36),
      });
    });
    context.restore();
  });

  return (
    <section className="cluster-scene-stage" aria-label="Recorded path playback">
      <figure className="cluster-scene" aria-hidden={Boolean(opening)}>
        <canvas
          className="representative-paths"
          ref={canvas}
          role="img"
          aria-label="Cars follow their recorded five-second paths, with each car colored to match its trajectory"
        />
        {!opening && (
          <figcaption className="data-figure-caption cluster-view-caption">
            <section>
              <strong>{clusters.length.toLocaleString()}</strong>
              Representatives
            </section>
          </figcaption>
        )}
      </figure>
      {opening}
      <section className="cluster-playback-slot" inert={Boolean(opening)}>
        {playbackControls}
      </section>
    </section>
  );
}
