import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { cityBounds, routeTrip, snapRoad } from './city.js';
import { worldPose } from './mission.js';
import { mapCamera } from './stockholmAtlas.js';

function world(camera, u, v) {
  const { width, anchor, angle, scale, x, y } = camera;
  const dx = (u - width / 2) / scale,
    dy = (v - anchor) / scale;
  return {
    x: x + dx * Math.cos(angle) + dy * Math.sin(angle),
    y: y - dx * Math.sin(angle) + dy * Math.cos(angle),
  };
}

export default function useMapControls(canvas, paint, playback, onRoute) {
  const view = useRef(null);
  const last = useRef(null);
  const [notice, setNotice] = useState('');
  function camera(frame, width, height, intro) {
    const c = view.current
      ? { ...view.current, anchor: height / 2 }
      : mapCamera(frame, width, height, intro);
    last.current = {
      ...c,
      width,
      height,
      radius: Math.hypot(width / 2, Math.max(c.anchor, height - c.anchor)) / c.scale,
      manual: !!view.current,
    };
    return last.current;
  }
  const change = useCallback(
    (next) => {
      playback.current.intro = 1;
      view.current = next;
      paint.current?.();
    },
    [paint, playback],
  );
  const transform = useCallback(
    (from, to, factor) => {
      const c = last.current;
      if (!c) return;
      const target = world(c, ...from);
      const scale = Math.min(32, Math.max(Math.min(c.width, c.height) / 14000, c.scale * factor));
      const offset = world({ ...c, x: 0, y: 0, scale, anchor: c.height / 2 }, ...to);
      const dx = target.x - offset.x - cityBounds.x,
        dy = target.y - offset.y - cityBounds.y;
      const limit = Math.max(1, Math.hypot(dx, dy) / cityBounds.radius);
      change({
        x: cityBounds.x + dx / limit,
        y: cityBounds.y + dy / limit,
        scale,
        angle: c.angle,
      });
    },
    [change],
  );
  function zoom(factor) {
    const c = last.current;
    if (c) transform([c.width / 2, c.height / 2], [c.width / 2, c.height / 2], factor);
  }
  function overview() {
    const c = last.current;
    if (c)
      change({
        x: cityBounds.x,
        y: cityBounds.y,
        scale: Math.min(c.width, c.height) / (2.1 * cityBounds.radius),
        angle: 0,
      });
  }
  useLayoutEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  useLayoutEffect(() => {
    const surface = canvas.current;
    const pointers = new Map();
    let origin,
      drag = false;
    function local(event) {
      const rect = surface.getBoundingClientRect();
      return [event.clientX - rect.left, event.clientY - rect.top];
    }
    function gesture() {
      const [a, b] = pointers.values();
      return b
        ? {
            center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
            span: Math.hypot(a[0] - b[0], a[1] - b[1]),
          }
        : { center: a, span: 1 };
    }
    function down(e) {
      if (e.button !== 0 || pointers.size >= 2) return;
      surface.setPointerCapture(e.pointerId);
      origin = local(e);
      drag = pointers.size > 0;
      pointers.set(e.pointerId, origin);
    }
    function move(e) {
      if (!pointers.has(e.pointerId)) return;
      const p = local(e);
      if (!drag && Math.hypot(p[0] - origin[0], p[1] - origin[1]) < 6) return;
      drag = true;
      const before = gesture();
      pointers.set(e.pointerId, p);
      const after = gesture();
      transform(before.center, after.center, Math.max(1, after.span) / Math.max(1, before.span));
    }
    function up(e) {
      if (!pointers.delete(e.pointerId) || drag || !last.current) return;
      const c = last.current;
      const end = snapRoad(world(c, ...local(e)), (e.pointerType === 'touch' ? 12 : 6) / c.scale);
      if (!end) {
        setNotice('Choose a point on a road');
        return;
      }
      const { road, ego } = playback.current.current;
      const start = snapRoad(worldPose(road, ego.x, 0, 0, true), 12);
      const trip = routeTrip(start, end);
      if (!trip) {
        setNotice('Choose a different destination');
        return;
      }
      setNotice('Destination · ' + (end.street.name || 'Selected road'));
      onRoute(trip);
    }
    function cancel(e) {
      pointers.delete(e.pointerId);
    }
    function wheel(e) {
      e.preventDefault();
      const p = local(e);
      transform(
        p,
        p,
        Math.exp(-Math.max(-1, Math.min(1, e.deltaY * (e.deltaMode ? 0.12 : 0.003)))),
      );
    }
    const events = {
      pointerdown: down,
      pointermove: move,
      pointerup: up,
      pointercancel: cancel,
      lostpointercapture: cancel,
      wheel,
    };
    for (const [type, fn] of Object.entries(events))
      surface.addEventListener(type, fn, { passive: false });
    return () => {
      for (const [type, fn] of Object.entries(events)) surface.removeEventListener(type, fn);
    };
  }, [canvas, playback, onRoute, transform]);
  return { camera, zoom, overview, follow: () => change(null), notice };
}
