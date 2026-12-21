import {
  now as storyNow,
  requestFrame as storyRequestFrame,
  cancelFrame as storyCancelFrame,
} from '../../story/storyClock.js';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  cartesianFrame,
  drawPathBackdrop,
  trajectoryWidth,
  plotPoint,
  upwardViewport,
} from '../../visualization/cartesianPlot.js';
import { sceneColors } from '../../visualization/trajectoryDrawing.js';
import { exemplarColors } from './exemplarPalette.js';
import { ease } from '../../visualization/trajectoryPose.js';
import { prepareDrive } from './prepareDrive.js';
import { opening } from './openingTimeline.js';

import storyRasterUrl from '../../assets/story-raster.png';
import storyRaster from '../../assets/story-raster.json';

const captionChanges = Object.values(opening).slice(1, -1);

export default function CorpusOpening({ catalog, representatives, onFinish, startPhaseProgress }) {
  const figure = useRef(null),
    backdrop = useRef(null),
    example = useRef(null),
    raster = useRef(null),
    selection = useRef(null),
    captions = useRef([]);
  const matchesRaster =
    catalog.windowCount === storyRaster.windowCount &&
    catalog.windowStrideFrames === storyRaster.windowStrideFrames &&
    catalog.positionScale === storyRaster.positionScale &&
    JSON.stringify(catalog.bounds) === JSON.stringify(storyRaster.bounds);
  const [rasterAvailable, setRasterAvailable] = useState(matchesRaster);
  const preparing = Boolean(catalog.exampleDrive);
  const [captionPhase, setCaptionPhase] = useState(preparing ? 0 : 5);
  useLayoutEffect(() => {
    let started,
      request,
      stopProgress,
      generation = 0;
    function setup() {
      const current = ++generation;
      storyCancelFrame(request);
      stopProgress?.();
      const { clientWidth: width, clientHeight: height } = figure.current;
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      for (const canvas of [backdrop.current, raster.current, example.current, selection.current]) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        canvas.getContext('2d').setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      const frame = cartesianFrame(catalog.bounds, catalog.positionScale);
      const viewport = upwardViewport(frame, width, height, 0.94);
      const { x0, y0, scale } = viewport;
      const background = backdrop.current.getContext('2d');
      const theme = sceneColors(backdrop.current);
      const context = selection.current.getContext('2d');
      const colors = exemplarColors(representatives.map((_, index) => index));
      context.lineWidth = trajectoryWidth(frame, scale);
      representatives.forEach(({ path }, index) => {
        context.strokeStyle = 'rgb(' + colors.get(String(index)).join(' ') + ')';
        context.beginPath();
        for (const [x, y] of path) context.lineTo(...plotPoint(x, y, viewport));
        context.stroke();
      });
      backdrop.current.style.opacity =
        raster.current.style.opacity =
        selection.current.style.opacity =
          '0';
      function startAnimation(hasCloud) {
        started ??= storyNow();
        const intro = preparing ? opening.cloud * 1000 : 0;
        const drawExample =
          preparing && prepareDrive(example.current, catalog, theme, width, height, viewport);
        let lastView, lastHullAlpha;
        let selecting = false;
        if (preparing) stopProgress = startPhaseProgress('Preparing windows', intro, started);
        function animate(now) {
          const time = (now - started - intro) / 1000 + opening.cloud;
          if (!selecting && time >= opening.cloud) {
            selecting = true;
            stopProgress = startPhaseProgress(
              'Selecting paths',
              (opening.end - opening.cloud) * 1000,
              started + intro,
            );
          }
          const reveal = preparing ? ease(opening.cloud, opening.cloud + 0.5, time) : 1;
          const view = drawExample && reveal < 1 ? drawExample(time) : viewport;
          example.current.style.opacity = String(1 - reveal);
          const gridAlpha = preparing ? ease(opening.origin, opening.origin + 0.4, time) : 1;
          const hullAlpha = ease(opening.cloud + 0.5, opening.cloud + 1.3, time);
          backdrop.current.style.opacity = String(gridAlpha);
          if (
            gridAlpha &&
            (view.scale !== lastView?.scale ||
              view.x0 !== lastView.x0 ||
              view.y0 !== lastView.y0 ||
              hullAlpha !== lastHullAlpha)
          ) {
            drawPathBackdrop(background, theme, catalog, view, width, height, hullAlpha);
            lastView = view;
            lastHullAlpha = hullAlpha;
          }
          const amount = ease(opening.representatives - 0.6, opening.representatives + 0.6, time);
          const transitions = captionChanges.map((at) => ease(at - 0.2, at + 0.2, time));
          if (!preparing) transitions.fill(1, 0, 5);
          const phase = transitions.findIndex((value) => value < 0.5);
          setCaptionPhase(phase < 0 ? transitions.length : phase);
          captions.current.forEach((element, index) => {
            element.style.opacity = String(
              (transitions[index - 1] ?? 1) * (1 - (transitions[index] ?? 0)),
            );
          });
          raster.current.style.opacity = String(reveal * (1 - amount));
          selection.current.style.opacity = String(hasCloud ? amount : reveal);
          if (time >= opening.end) onFinish();
          else request = storyRequestFrame(animate);
        }
        animate(storyNow());
      }
      if (matchesRaster) {
        const image = new Image();
        image.onload = () => {
          if (current !== generation) return;
          const ctx = raster.current.getContext('2d');
          ctx.save();
          ctx.translate(x0, y0);
          ctx.rotate(-Math.PI / 2);
          ctx.drawImage(
            image,
            frame.min[0] * scale,
            -frame.max[1] * scale,
            (frame.max[0] - frame.min[0]) * scale,
            (frame.max[1] - frame.min[1]) * scale,
          );
          ctx.restore();
          startAnimation(true);
        };
        image.onerror = () => {
          if (current === generation) {
            setRasterAvailable(false);
            startAnimation(false);
          }
        };
        image.src = storyRasterUrl;
      } else startAnimation(false);
    }
    setup();
    const observer = new ResizeObserver(setup);
    observer.observe(figure.current);
    return () => {
      generation++;
      observer.disconnect();
      storyCancelFrame(request);
      stopProgress?.();
    };
  }, [catalog, representatives, matchesRaster, preparing, onFinish, startPhaseProgress]);
  return (
    <figure className="corpus-opening" ref={figure}>
      <canvas className="data-cloud" ref={backdrop} aria-hidden="true" />
      <canvas className="data-cloud" ref={raster} aria-hidden="true" />
      <canvas className="data-cloud" ref={example} aria-hidden="true" />
      <canvas className="data-cloud" ref={selection} aria-hidden="true" />
      <figcaption className="data-figure-caption">
        {[
          [catalog.count?.toLocaleString(), 'Recorded trajectories'],
          ['5 s', 'Windows starting 1 s apart'],
          ['Shared origin'],
          ['Shared heading'],
          ['Mirror paths ending on the right'],
          [
            catalog.windowCount?.toLocaleString() ?? representatives.length.toLocaleString(),
            rasterAvailable ? 'Five-second windows' : 'Windows in the dataset',
          ],
          [representatives.length.toLocaleString(), 'Representatives'],
        ].map(([heading, label], index) => (
          <section
            key={label ?? heading}
            ref={(element) => {
              captions.current[index] = element;
            }}
            aria-hidden={captionPhase !== index}
            style={{ opacity: index === (preparing ? 0 : 5) ? 1 : 0 }}
          >
            <strong className={label ? undefined : 'data-step-title'}>{heading}</strong>
            {label}
          </section>
        ))}
      </figcaption>
    </figure>
  );
}
