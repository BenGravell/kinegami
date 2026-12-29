import { sampleRate } from './quinticPlanner.js';
import useMapControls from './useMapControls.js';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { prepareCanvas } from '../../visualization/useSceneCanvas.js';
import { sceneColors } from '../../visualization/trajectoryDrawing.js';
import { candidateCostColors } from './candidateCostColors.js';
import { createMap } from './engines/index.js';
import { joinRoute, startMission, worldPose } from './mission.js';
import { interpolateFrame, missionFrame, shortenFrame } from './missionFrame.js';

function initialFrame(leg = 0, mission = 'stockholm', trip) {
  const state = startMission(leg, mission, trip);
  state.traffic.forEach((car, id) => {
    car.id = id;
  });
  return { ...missionFrame(state), seed: state.seed, road: state.road, leg, accelerationTrail: [] };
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

export default function useMissionPlayback(running, draw) {
  const [initial, setInitial] = useState(initialFrame);
  const [state, setState] = useState(initial);
  const [emergencyMode, setEmergencyMode] = useState(false);
  const [failed, setFailed] = useState(false);
  const canvas = useRef(null);
  const paint = useRef(null);
  const playback = useRef(null);
  const render = useRef(draw);
  const router = useRef(null);
  const requestId = useRef(0);
  useLayoutEffect(() => {
    const worker = new Worker(new URL('./route.worker.js', import.meta.url), { type: 'module' });
    router.current = worker;
    return () => worker.terminate();
  }, []);
  const route = useCallback((selected, teleport, notify) => {
    const clock = playback.current;
    const worker = router.current;
    const id = ++requestId.current;
    if (selected.blocked) {
      notify(false);
      return;
    }
    const { a, b, point, t, street } = selected;
    const { kind, name, oneWay, lanes } = street;
    const location = { a, b, point, t, street: { kind, name, oneWay, lanes } };
    if (teleport) {
      const { road } = clock.current;
      const destination = worldPose(road, road.length, 0, 0, true);
      worker.onmessage = ({ data }) => {
        if (data.id !== id || playback.current !== clock || requestId.current !== id) return;
        if (!data.trip) {
          notify(false);
          return;
        }
        const frame = initialFrame(0, 'custom', data.trip);
        setInitial(frame);
        setState(frame);
        notify(true);
      };
      worker.onerror = () => {
        if (playback.current === clock && requestId.current === id) notify(false);
      };
      worker.postMessage({ id, teleport: location, destination });
      return;
    }
    const [x, y] = point;
    function apply(update) {
      if (playback.current !== clock || requestId.current !== id) return;
      if (!update) {
        notify(false);
        return;
      }
      const road = joinRoute(clock.current.road, update);
      notify(true);
      if (clock.current.complete) {
        const frame = initialFrame(0, 'custom', road.trip);
        setInitial(frame);
        setState(frame);
        return;
      }
      // The worker may still be computing one frame for the previous route.
      update.seed = Math.floor(Math.random() * 2 ** 32);
      clock.worker.postMessage({ update }, update.values ? [update.values.buffer] : []);
      if (update.finish && !clock.queued) clock.pendingFinish = road;
      const replace = (frame, previous) =>
        update.finish
          ? shortenFrame(frame, previous, road)
          : frame && { ...frame, road, complete: false };
      clock.current = replace(clock.current, clock.current);
      clock.next = replace(clock.next, clock.current);
      clock.queued = replace(clock.queued, clock.next);
      setState(clock.current);
      paint.current?.();
    }
    function search() {
      const { road, ego } = clock.current;
      const start = Math.min(road.length, Math.floor(ego.station));
      const join = Math.min(road.length, start + Math.ceil(14 + ego.speed * 2));
      // A tap on the committed approach simply shortens the current drive.
      let finish,
        nearest = 2;
      for (let i = start + 1; i <= join; i++) {
        const p = road.samples[i];
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < nearest) {
          nearest = d;
          finish = i;
        }
      }
      const departure = worldPose(road, finish ?? join, 0, 0, true);
      worker.onmessage = ({ data }) => {
        if (data.id !== id || playback.current !== clock || requestId.current !== id) return;
        // A slow device may have driven past the proposed splice while searching.
        if (
          (finish
            ? clock.current.ego.station >= finish
            : join < road.length &&
              clock.current.ego.station + 5 + clock.current.ego.speed > join) &&
          !clock.current.complete
        ) {
          search();
          return;
        }
        if (clock.current.complete && start < road.length) {
          search();
          return;
        }
        apply(data.update);
      };
      worker.onerror = () => {
        if (playback.current === clock && requestId.current === id) notify(false);
      };
      if (finish) {
        const name = road.legs.findLast((l) => l.s <= start).name;
        worker.postMessage({
          id,
          departure,
          finish: {
            start,
            join,
            finish,
            legs: [{ s: 0, name }],
            size: 300,
            viewBox: [x - 150, y - 150, 300, 300].join(' '),
          },
        });
      } else {
        worker.postMessage({ id, departure, destination: location, start, join });
      }
    }
    search();
  }, []);
  const cancelRoute = useCallback(() => {
    requestId.current++;
  }, []);
  const controls = useMapControls(canvas, paint, playback, route, cancelRoute);
  const camera = useRef(controls.camera);
  const { setSelecting } = controls;

  useLayoutEffect(() => {
    if (state.complete) setSelecting((mode) => mode ?? 'destination');
  }, [state.complete, setSelecting]);

  useLayoutEffect(() => {
    const surface = canvas.current;
    const map = createMap(surface, () => paint.current?.());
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
          map,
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
      map.dispose();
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
    const worker = new Worker(new URL('./mission.worker.js', import.meta.url), { type: 'module' });
    clock.worker = worker;
    worker.onerror = () => setFailed(true);
    worker.onmessage = ({ data }) => {
      if (playback.current !== clock) return;
      if (clock.pendingFinish) {
        data = shortenFrame(data, clock.next ?? clock.current, clock.pendingFinish);
        clock.pendingFinish = null;
      }
      if (data.plan) preparePlan(data.plan);
      data.road = clock.current.road;
      data.complete = data.ego.station >= data.road.length;
      if (!clock.next) {
        clock.next = data;
        worker.postMessage(null);
      } else clock.queued = data;
    };
    clock.start = {
      leg: initial.leg,
      mission: initial.road.mission,
      seed: initial.seed,
      trip: initial.road.trip,
    };
    return () => worker.terminate();
  }, [initial]);

  useLayoutEffect(() => {
    const clock = playback.current;
    clock.worker.postMessage({ ...clock.start, emergencyMode });
    clock.start = null;
  }, [initial, emergencyMode]);

  useLayoutEffect(() => {
    camera.current = controls.camera;
    render.current = draw;
    if (!running || state === initial) paint.current?.();
  });

  useLayoutEffect(() => {
    if (running) paint.current?.();
  }, [controls.selecting, running]);

  useLayoutEffect(() => {
    if (!running || failed) return;
    const clock = playback.current;
    let request, last;
    function tick(now) {
      const elapsed =
        last === undefined ? 0 : Math.min(clock.intro < 1 ? 100 : 1000 / sampleRate, now - last);
      last = now;
      if (clock.intro < 1) {
        clock.intro = Math.min(1, clock.intro + elapsed / 2200);
        paint.current?.();
      } else if (clock.next) {
        clock.fraction += (elapsed * sampleRate) / 1000;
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
          if (clock.next) clock.worker.postMessage(null);
          setState(clock.current);
        }
        paint.current?.();
      }
      request = requestAnimationFrame(tick);
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [running, initial, failed]);

  function jump(leg, mission = state.road.mission) {
    cancelRoute();
    controls.setSelecting(null);
    controls.follow();
    const frame = initialFrame(leg, mission, mission === 'custom' ? state.road.trip : undefined);
    setInitial(frame);
    setState(frame);
  }
  return { state, canvas, jump, failed, controls, emergencyMode, setEmergencyMode };
}
