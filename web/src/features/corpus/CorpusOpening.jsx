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

export default function CorpusOpening({ catalog, clusters, onFinish, startPhaseProgress }) {
  const figure = useRef(null),
    backdrop = useRef(null),
    example = useRef(null),
    raster = useRef(null),
    vectors = useRef(null),
    captions = useRef([]);
  const visibleCount = clusters.reduce((total, group) => total + group.members.length, 0);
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
      const { width, height } = figure.current.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      for (const canvas of [backdrop.current, raster.current, example.current]) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        canvas.getContext('2d').setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      const frame = cartesianFrame(catalog.bounds, catalog.positionScale);
      const viewport = upwardViewport(frame, width, height, 0.94);
      const { x0, y0, scale } = viewport;
      drawPathBackdrop(
        backdrop.current.getContext('2d'),
        sceneColors(backdrop.current),
        catalog,
        viewport,
        width,
        height,
      );
      const prepared = document.createElement('canvas');
      prepared.width = raster.current.width;
      prepared.height = raster.current.height;
      const context = prepared.getContext('2d');
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.strokeStyle = 'rgb(83 83 83 / 35%)';
      const lineWidth = trajectoryWidth(frame, scale);
      context.lineWidth = lineWidth;
      backdrop.current.style.opacity = raster.current.style.opacity = '0';
      const svg = vectors.current;
      svg.replaceChildren();
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.style.opacity = '0';
      const colors = exemplarColors(clusters.map((_, index) => index));
      const sampled = [],
        representatives = [];
      const createPath = (color, width) => {
        const element = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        element.setAttribute('fill', 'none');
        element.setAttribute('stroke', color);
        element.setAttribute('stroke-width', width);
        svg.appendChild(element);
        return element;
      };
      clusters.forEach(({ members, path }, group) => {
        const color = `rgb(${colors.get(String(group)).join(' ')})`;
        const count = Math.min(100, members.length);
        for (let i = 0; i < count; i++) {
          sampled.push({
            member: members[Math.floor(((i + 0.5) * members.length) / count)],
            target: path,
            element: createPath(color, lineWidth),
          });
        }
        const element = createPath(color, lineWidth);
        element.setAttribute(
          'd',
          path
            .map(([x, y], i) => `${i ? 'L' : 'M'}${plotPoint(x, y, viewport).join(',')}`)
            .join(''),
        );
        representatives.push(element);
      });
      function updateVectors(amount) {
        for (const { member, target, element } of sampled) {
          let d = '';
          for (let i = 0; i < member.length; i += 2) {
            const x = member[i] * catalog.positionScale,
              y = member[i + 1] * catalog.positionScale;
            d += `${i ? 'L' : 'M'}${plotPoint(
              x + (target[i / 2][0] - x) * amount,
              y + (target[i / 2][1] - y) * amount,
              viewport,
            )
              .map((v) => v.toFixed(1))
              .join(',')}`;
          }
          element.setAttribute('d', d);
          element.setAttribute('opacity', String(0.35 * (1 - amount)));
        }
        representatives.forEach((element) => element.setAttribute('opacity', String(amount)));
      }
      updateVectors(0);
      let group = 0,
        index = 0;
      function startAnimation() {
        started ??= storyNow();
        const intro = preparing ? opening.cloud * 1000 : 0;
        const drawExample =
          preparing &&
          prepareDrive(
            example.current,
            catalog,
            sceneColors(example.current),
            width,
            height,
            viewport,
          );
        let organizing = false;
        if (preparing) stopProgress = startPhaseProgress('Preparing windows', intro, started);
        function animate(now) {
          const time = (now - started - intro) / 1000 + opening.cloud;
          if (!organizing && time >= opening.cloud) {
            organizing = true;
            stopProgress = startPhaseProgress(
              'Organizing paths',
              (opening.end - opening.cloud) * 1000,
              started + intro,
            );
          }
          const reveal = preparing ? ease(opening.cloud - 0.3, opening.cloud + 0.5, time) : 1;
          if (drawExample && reveal < 1) drawExample(time);
          example.current.style.opacity = String(1 - reveal);
          backdrop.current.style.opacity = String(
            ease(opening.cloud + 0.5, opening.cloud + 1.3, time),
          );
          const fade = ease(opening.groups - 0.5, opening.groups + 0.5, time);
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
          raster.current.style.opacity = String(reveal * (1 - fade));
          svg.style.opacity = String(fade);
          if (amount > 0) updateVectors(amount);
          if (time >= opening.end) onFinish();
          else request = storyRequestFrame(animate);
        }
        animate(storyNow());
      }
      function paintBatch() {
        const deadline = storyNow() + 8;
        while (group < clusters.length && storyNow() < deadline) {
          const members = clusters[group].members;
          const end = Math.min(index + 128, members.length);
          for (; index < end; index++) {
            const path = members[index];
            context.beginPath();
            for (let i = 0; i < path.length; i += 2) {
              const [x, y] = plotPoint(
                path[i] * catalog.positionScale,
                path[i + 1] * catalog.positionScale,
                viewport,
              );
              if (i === 0) context.moveTo(x, y);
              else context.lineTo(x, y);
            }
            context.stroke();
          }
          if (index === members.length) {
            group++;
            index = 0;
          }
        }
        if (group < clusters.length) request = storyRequestFrame(paintBatch);
        else {
          const visible = raster.current.getContext('2d');
          visible.drawImage(prepared, 0, 0, width, height);
          startAnimation();
        }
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
          startAnimation();
        };
        image.onerror = () => {
          if (current === generation) {
            setRasterAvailable(false);
            request = storyRequestFrame(paintBatch);
          }
        };
        image.src = storyRasterUrl;
      } else request = storyRequestFrame(paintBatch);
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
  }, [catalog, clusters, matchesRaster, preparing, onFinish, startPhaseProgress]);
  return (
    <figure className="corpus-opening" ref={figure}>
      <canvas className="data-cloud" ref={backdrop} aria-hidden="true" />
      <canvas className="data-cloud" ref={raster} aria-hidden="true" />
      <canvas className="data-cloud" ref={example} aria-hidden="true" />
      <svg className="data-cloud" ref={vectors} aria-hidden="true" />
      <figcaption className="data-figure-caption">
        {[
          [catalog.count?.toLocaleString(), 'Recorded trajectories'],
          ['5 s', 'Windows starting 1 s apart'],
          ['Shared origin'],
          ['Shared heading'],
          ['Mirror paths ending on the right'],
          [
            (rasterAvailable ? catalog.windowCount : visibleCount).toLocaleString(),
            'Five-second windows',
          ],
          [clusters.length.toLocaleString(), 'Groups'],
          [clusters.length.toLocaleString(), 'Representatives'],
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
