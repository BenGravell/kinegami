import { useLayoutEffect, useMemo, useRef } from 'react';
import {
  cartesianFrame,
  drawPathBackdrop,
  trajectoryWidth,
  plotPoint,
} from '../../visualization/cartesianPlot.js';
import { storyPathLegend } from './storyPathGeometry.js';
import { diveViewport } from '../../visualization/trajectoryCamera.js';
import { ease } from '../../visualization/trajectoryPose.js';

export default function ClusterPlots({
  catalog,
  clusters,
  frame,
  progress,
  Dive,
  onDiveReady,
  onDiveError,
  playbackControls,
  showPlayback,
  opening,
}) {
  const bounds = useMemo(() => cartesianFrame(catalog.bounds, catalog.positionScale), [catalog]);
  const tracks = useMemo(() => {
    const legend = storyPathLegend(clusters.map(({ path }) => path.at(-1)));
    return clusters.map((cluster, index) => ({
      ...cluster,
      ...legend[index],
      positionScale: catalog.positionScale,
    }));
  }, [clusters, catalog.positionScale]);
  const canvas = useRef(null);
  const viewport = useRef(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    function draw() {
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      const context = element.getContext('2d');
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const view = diveViewport(bounds, width, height);
      drawPathBackdrop(context, catalog, bounds, view);
      for (const track of tracks) {
        context.beginPath();
        for (const [x, y] of track.path) context.lineTo(...plotPoint(x, y, view));
        context.strokeStyle = `rgb(${track.color.join(' ')})`;
        context.lineWidth = trajectoryWidth(bounds, view.scale);
        context.stroke();
      }
    }
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    draw();
    return () => observer.disconnect();
  }, [bounds, catalog, tracks]);
  const reveal = ease(0.25, 0.7, progress);
  return (
    <section className="cluster-dive-stage" aria-label="Recorded paths in 2D and 3D">
      <section
        className="cluster-map-stage"
        aria-hidden={reveal > 0.5}
        style={{ opacity: 1 - reveal }}
      >
        <canvas
          className="representative-paths"
          ref={canvas}
          role="img"
          aria-label="Twelve representative five-second paths"
        />
      </section>
      {Dive && (
        <section
          className="cluster-chase-stage"
          aria-hidden={reveal <= 0.5}
          style={{ opacity: reveal, visibility: reveal === 0 ? 'hidden' : undefined }}
        >
          <Dive
            tracks={tracks}
            bounds={bounds}
            hull={catalog.hull}
            frame={progress ? frame : 0}
            descent={ease(0.69, 1, progress)}
            interactive={progress === 1}
            viewport={viewport}
            onError={onDiveError}
            onReady={onDiveReady}
          />
        </section>
      )}
      {opening}
      {!opening && (
        <div className="data-figure-caption cluster-view-caption">
          <section style={{ opacity: 1 - reveal }} aria-hidden={reveal > 0.5}>
            <strong>{clusters.length.toLocaleString()}</strong>
            Representatives
          </section>
          <section style={{ opacity: reveal }} aria-hidden={reveal <= 0.5}>
            <strong>3D</strong>
            view
          </section>
        </div>
      )}
      <div className="cluster-playback-slot" inert={!showPlayback}>
        {playbackControls}
      </div>
    </section>
  );
}
