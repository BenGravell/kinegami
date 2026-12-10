import {
  now as storyNow,
  requestFrame as storyRequestFrame,
  cancelFrame as storyCancelFrame,
} from './storyClock.js';
import { useLayoutEffect, useRef, useState } from 'react';
import { cartesianFrame, drawPathBackdrop, trajectoryWidth, plotPoint } from './cartesianPlot.js';
import { diveViewport } from './trajectoryCamera.js';
import { exemplarColors } from './exemplarPalette.js';
import { ease } from './trajectoryPose.js';
import storyRasterUrl from './assets/story-raster.png';

export default function CorpusOpening({ catalog, clusters, onFinish, startPhaseProgress }) {
  const figure = useRef(null),
    backdrop = useRef(null),
    raster = useRef(null),
    vectors = useRef(null),
    gash = useRef(null),
    knife = useRef(null),
    captions = useRef([]);
  const visibleCount = clusters.reduce((total, group) => total + group.members.length, 0);
  const matchesRaster =
    catalog.positionScale === 0.05 && JSON.stringify(catalog.bounds) === '[[-140,-83],[2379,719]]';
  const [rasterAvailable, setRasterAvailable] = useState(matchesRaster);
  const [captionPhase, setCaptionPhase] = useState(0);
  useLayoutEffect(() => {
    let request,
      stopProgress,
      generation = 0;
    function setup() {
      const current = ++generation;
      storyCancelFrame(request);
      stopProgress?.();
      const { width, height } = figure.current.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      for (const canvas of [backdrop.current, raster.current]) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        canvas.getContext('2d').setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      const frame = cartesianFrame(catalog.bounds, catalog.positionScale);
      const viewport = diveViewport(frame, width, height);
      const { x0, y0, scale } = viewport;
      drawPathBackdrop(backdrop.current.getContext('2d'), catalog, frame, viewport);
      const prepared = document.createElement('canvas');
      prepared.width = raster.current.width;
      prepared.height = raster.current.height;
      const context = prepared.getContext('2d');
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.strokeStyle = 'rgb(83 83 83 / 35%)';
      const lineWidth = trajectoryWidth(frame, scale);
      context.lineWidth = lineWidth;
      raster.current.style.opacity = '1';
      const svg = vectors.current;
      svg.replaceChildren();
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      gash.current.setAttribute('viewBox', `0 0 ${width} ${height}`);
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
        const start = storyNow(),
          duration = 5700;
        let currentCaption = 0;
        setCaptionPhase(0);
        const right = x0 - frame.min[1] * scale;
        const left = x0 - frame.max[1] * scale;
        const cutStart = y0 - (frame.max[0] - frame.min[0]) * scale * 0.44;
        stopProgress = startPhaseProgress('Organizing paths', duration, start);
        function animate(now) {
          const time = now - start;
          const turn = ease(1200, 1500, time),
            plunge = ease(1500, 1680, time),
            cut = ease(1680, 2250, time),
            lift = ease(2250, 2500, time),
            x = right + (left - right) * cut,
            y = cutStart + (y0 - cutStart) * cut,
            dx = x - right,
            dy = y - cutStart,
            length = Math.hypot(dx, dy) || 1,
            gap = Math.min(7, length * 0.025),
            nx = (-dy / length) * gap,
            ny = (dx / length) * gap;
          const depth = plunge * (1 - lift) * 0.12;
          const penetration = knife.current.offsetWidth * depth;
          knife.current.style.left = `${x - penetration * Math.sin(Math.PI / 9)}px`;
          knife.current.style.top = `${y + penetration * Math.cos(Math.PI / 9) - lift * 25}px`;
          knife.current.style.rotate = `${37 + 73 * turn - 30 * lift}deg`;
          knife.current.style.clipPath = `inset(0 0 0 ${depth * 100}%)`;
          knife.current.style.opacity = String(ease(1200, 1300, time) * (1 - lift));
          const wound = gash.current;
          wound.style.opacity = String(1 - ease(2300, 3100, time));
          wound.firstChild.setAttribute(
            'd',
            `M${right},${cutStart} L${x + nx},${y + ny} L${x},${y} L${x - nx},${y - ny} Z`,
          );
          wound.lastChild.setAttribute(
            'd',
            `M${right},${cutStart} L${x + nx},${y + ny} L${x},${y}`,
          );
          const fade = ease(2300, 3200, time),
            amount = ease(3900, 5000, time);
          captions.current[0].style.opacity = String(1 - fade);
          captions.current[1].style.opacity = String(fade * (1 - amount));
          captions.current[2].style.opacity = String(amount);
          const nextCaption = amount >= 0.5 ? 2 : fade >= 0.5 ? 1 : 0;
          if (nextCaption !== currentCaption) {
            currentCaption = nextCaption;
            setCaptionPhase(nextCaption);
          }
          raster.current.style.opacity = String(1 - fade);
          svg.style.opacity = String(fade);
          if (amount > 0) updateVectors(amount);
          if (time >= duration) onFinish();
          else request = storyRequestFrame(animate);
        }
        request = storyRequestFrame(animate);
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
  }, [catalog, clusters, matchesRaster, onFinish, startPhaseProgress]);
  return (
    <figure className="corpus-opening" ref={figure}>
      <canvas className="data-cloud" ref={backdrop} aria-hidden="true" />
      <canvas className="data-cloud" ref={raster} aria-hidden="true" />
      <svg className="data-cloud" ref={vectors} aria-hidden="true" />
      <svg className="data-cloud data-gash" ref={gash} aria-hidden="true">
        <path />
        <path />
      </svg>
      <bdi className="data-knife" ref={knife} aria-hidden="true">
        <i className="data-knife-blade" />
        <i className="data-knife-handle" />
      </bdi>
      <figcaption className="data-figure-caption">
        {[
          [(rasterAvailable ? 160990 : visibleCount).toLocaleString(), 'Five-second windows'],
          [clusters.length.toLocaleString(), 'Groups'],
          [clusters.length.toLocaleString(), 'Representatives'],
        ].map(([count, label], index) => (
          <section
            key={label}
            ref={(element) => {
              captions.current[index] = element;
            }}
            aria-hidden={captionPhase !== index}
            style={{ opacity: index === 0 ? 1 : 0 }}
          >
            <strong>{count}</strong>
            {label}
          </section>
        ))}
      </figcaption>
    </figure>
  );
}
