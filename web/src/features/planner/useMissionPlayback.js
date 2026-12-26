import useMapControls from './useMapControls.js';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { prepareCanvas } from '../../visualization/useSceneCanvas.js';
import { sceneColors } from '../../visualization/trajectoryDrawing.js';
import { candidateCostColors } from './candidateCostColors.js';
import { createAtlas } from './stockholmAtlas.js';
import { startMission } from './mission.js';
import { interpolateFrame, missionFrame } from './missionFrame.js';

function initialFrame(leg = 0, mission = 'stockholm', trip) {
  const state = startMission(leg, mission, trip);
  state.traffic.forEach((car, id) => {
    car.id = id;
  });
  return { ...missionFrame(state), road: state.road, leg, accelerationTrail: [] };
}

// Build geometry once per plan, then reuse it for every display refresh.
function preparePlan(plan) {
  const { coordinates, stride } = plan;
  for (const path of plan.paths) {
    const shape = new Path2D();
    for (let i = path.offset; i < path.offset + stride; i += 2)
      shape.lineTo(coordinates[i], coordinates[i + 1]);
    path.shape = shape;
  }
  plan.future = [];
  for (let i = plan.best.offset + 2; i < plan.best.offset + stride; i += 2)
    plan.future.push([coordinates[i], coordinates[i + 1]]);
  delete plan.coordinates;
  plan.paths.sort((a, b) => a.score - b.score);
  plan.colors = candidateCostColors(plan.paths);
}

export const accelerationTrailSamples = 25;

export default function useMissionPlayback(bank, running, draw) {
  const [initial, setInitial] = useState(initialFrame);
  const [state, setState] = useState(initial);
  const [failed, setFailed] = useState(false);
  const canvas = useRef(null);
  const paint = useRef(null);
  const playback = useRef(null);
  const render = useRef(draw);
  const route = useCallback((trip) => {
    const frame = initialFrame(0, 'custom', trip);
    setInitial(frame);
    setState(frame);
  }, []);
  const controls = useMapControls(canvas, paint, playback, route);
  const camera = useRef(controls.camera);

  useLayoutEffect(() => {
    const surface = canvas.current;
    const atlas = createAtlas(() => paint.current?.());
    const resize = () => {
      const width = surface.clientWidth,
        height = surface.clientHeight;
      const colors = sceneColors(surface);
      paint.current = () => {
        if (!width || !height) return;
        const { current, next, fraction } = playback.current;
        const frame = interpolateFrame(current, next, fraction);
        render.current(
          prepareCanvas(surface, width, height),
          colors,
          width,
          height,
          frame,
          atlas,
          playback.current.intro,
          camera.current(frame, width, height, playback.current.intro),
        );
      };
      paint.current?.();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(surface);
    return () => {
      observer.disconnect();
      atlas.dispose();
    };
  }, []);

  useLayoutEffect(() => {
    const overview =
      !initial.road.trip &&
      initial.leg === 0 &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const clock = {
      intro: overview ? 0 : 1,
      current: initial,
      next: null,
      queued: null,
      fraction: 0,
    };
    playback.current = clock;
    if (initial.complete) return;
    const worker = new Worker(new URL('./mission.worker.js', import.meta.url), { type: 'module' });
    clock.worker = worker;
    worker.onerror = () => setFailed(true);
    worker.onmessage = ({ data }) => {
      if (playback.current !== clock) return;
      preparePlan(data.plan);
      data.road = initial.road;
      if (!clock.next) {
        clock.next = data;
        if (!data.complete) worker.postMessage(null);
      } else clock.queued = data;
    };
    worker.postMessage({
      bank,
      leg: initial.leg,
      mission: initial.road.mission,
      trip: initial.road.trip,
    });
    return () => worker.terminate();
  }, [initial, bank]);

  useLayoutEffect(() => {
    camera.current = controls.camera;
    render.current = draw;
    if (!running || state === initial || state.complete) paint.current?.();
  });

  useLayoutEffect(() => {
    if (!running || initial.complete || failed) return;
    const clock = playback.current;
    let request, last;
    function tick(now) {
      const elapsed =
        last === undefined
          ? 0
          : Math.min(clock.intro < 1 ? 100 : 1000 / bank.sample_rate_hz, now - last);
      last = now;
      if (clock.intro < 1) {
        clock.intro = Math.min(1, clock.intro + elapsed / 2200);
        paint.current?.();
      } else if (clock.next) {
        clock.fraction += (elapsed * bank.sample_rate_hz) / 1000;
        if (clock.fraction >= 1 - 1e-8) {
          const { ego, accelerationTrail } = clock.current;
          clock.current = clock.next;
          clock.current.accelerationTrail = [
            ...accelerationTrail,
            {
              longitudinal: (ego.longitudinalAcceleration ?? 0) / 9.81,
              lateral: (ego.lateralAcceleration ?? 0) / 9.81,
            },
          ].slice(-(accelerationTrailSamples - 1));
          clock.next = clock.queued;
          clock.queued = null;
          clock.fraction = clock.next ? Math.max(0, clock.fraction - 1) : 0;
          if (clock.next && !clock.next.complete) clock.worker.postMessage(null);
          setState(clock.current);
        }
        paint.current?.();
      }
      if (!clock.current.complete) request = requestAnimationFrame(tick);
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [running, initial, bank, failed]);

  function jump(leg, mission = state.road.mission) {
    controls.follow();
    const frame = initialFrame(leg, mission, mission === 'custom' ? state.road.trip : undefined);
    setInitial(frame);
    setState(frame);
  }
  return { state, canvas, jump, failed, controls };
}
