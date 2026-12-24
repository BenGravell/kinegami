import { useLayoutEffect, useMemo, useRef } from 'react';
import { now, requestFrame, cancelFrame } from '../../story/storyClock.js';
import {
  cartesianFrame,
  drawPathBackdrop,
  trajectoryWidth,
} from '../../visualization/cartesianPlot.js';
import { drawVehicle, sceneColors } from '../../visualization/trajectoryDrawing.js';
import { ease, trajectoryHeadings, trajectoryPose } from '../../visualization/trajectoryPose.js';
import { prepareCanvas } from '../../visualization/useSceneCanvas.js';
import { storyPathLegend } from './storyPathGeometry.js';
import { peakZoomProgress, prepareStoryCamera } from './storyPathViewport.js';

export default function ClusterPlots({
  catalog,
  representatives,
  playing,
  startPhaseProgress,
  opening,
}) {
  const bounds = useMemo(() => cartesianFrame(catalog.bounds, catalog.positionScale), [catalog]);
  const tracks = useMemo(() => {
    const legend = storyPathLegend(representatives.map(({ path }) => path.at(-1)));
    return representatives.map(({ path }, index) => {
      // Cache in metres so camera motion and canvas resizes reuse the same geometry.
      const shape = new Path2D();
      for (const [x, y] of path) shape.lineTo(x, y);
      return {
        path,
        shape,
        headings: trajectoryHeadings(path),
        color: `rgb(${legend[index].color.join(' ')})`,
      };
    });
  }, [representatives]);
  const camera = useMemo(() => prepareStoryCamera(bounds, tracks), [bounds, tracks]);
  const canvas = useRef(null);
  const hasOpening = Boolean(opening);
  useLayoutEffect(() => {
    const surface = canvas.current;
    const colors = sceneColors(surface);
    const last = catalog.frames - 1;
    const duration = (last * 1000) / catalog.sampleRate;
    const trails = document.createElement('canvas');
    trails.width = 0;
    const length = bounds.max[0] - bounds.min[0];
    const breadth = bounds.max[1] - bounds.min[1];
    const fadeDuration = 700;
    let frame = 0,
      carOpacity = playing || hasOpening ? 0 : 1,
      width,
      height,
      context,
      request;
    function draw() {
      if (!context) return;
      const poses = tracks.map(({ path, headings }) => trajectoryPose(path, headings, frame));
      const progress = frame / Math.max(1, catalog.frames - 1);
      const view = camera(width, height, progress);
      const { x0, y0, scale } = view;
      drawPathBackdrop(context, colors, catalog, view, width, height);
      context.save();
      context.translate(x0, y0);
      context.transform(0, -scale, -scale, 0, 0, 0);
      context.drawImage(trails, bounds.min[0], bounds.min[1], length, breadth);
      poses.forEach(([x, y, heading], index) => {
        drawVehicle(context, x, y, heading, colors, {
          body: tracks[index].color,
          opacity: carOpacity,
        });
      });
      context.restore();
    }

    function resize() {
      width = surface.clientWidth;
      height = surface.clientHeight;
      context = width && height ? prepareCanvas(surface, width, height, 1.5) : null;
      if (!context) return;
      // Rasterize the static paths once at the closest camera scale.
      const resolution = Math.min(
        4096 / Math.max(length, breadth),
        (camera(width, height, peakZoomProgress).scale * surface.width) / width,
      );
      const w = Math.ceil(length * resolution);
      const h = Math.ceil(breadth * resolution);
      if (trails.width !== w || trails.height !== h) {
        trails.width = w;
        trails.height = h;
        const pen = trails.getContext('2d');
        pen.scale(w / length, h / breadth);
        pen.translate(-bounds.min[0], -bounds.min[1]);
        pen.lineWidth = trajectoryWidth(bounds, 1);
        pen.lineJoin = pen.lineCap = 'round';
        for (const { shape, color } of tracks) {
          pen.strokeStyle = color;
          pen.stroke(shape);
        }
      }
      draw();
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(surface);

    const start = now();
    const stopProgress =
      playing && duration > 0
        ? startPhaseProgress('Playing paths', duration + fadeDuration, start)
        : null;
    function advance(_, timestamp) {
      const elapsed = Math.max(0, timestamp - start);
      carOpacity = ease(0, fadeDuration, elapsed);
      frame = Math.min(last, (Math.max(0, elapsed - fadeDuration) * catalog.sampleRate) / 1000);
      draw();
      if (frame < last) request = requestFrame(advance);
    }
    if (playing && duration > 0) request = requestFrame(advance);
    return () => {
      observer.disconnect();
      cancelFrame(request);
      stopProgress?.();
    };
  }, [bounds, camera, catalog, hasOpening, playing, startPhaseProgress, tracks]);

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
              <strong>{representatives.length.toLocaleString()}</strong>
              Representatives
            </section>
          </figcaption>
        )}
      </figure>
      {opening}
    </section>
  );
}
