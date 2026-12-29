import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { cityBounds, snapDestination } from './city.js';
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

export default function useMapControls(canvas, paint, playback, onRoute, cancelRoute) {
  const view = useRef(null);
  const last = useRef(null);
  const [notice, setNotice] = useState('');
  const [selecting, setSelecting] = useState(false);
  const toggleDestination = useCallback(() => {
    if (selecting) cancelRoute();
    setNotice('');
    setSelecting(!selecting);
  }, [selecting, cancelRoute]);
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
      selecting,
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
    (from, to, factor, turn = 0) => {
      const c = last.current;
      if (!c) return;
      const target = world(c, ...from);
      const scale = Math.min(32, Math.max(Math.min(c.width, c.height) / 14000, c.scale * factor));
      const angle = c.angle + turn;
      const offset = world({ ...c, angle, x: 0, y: 0, scale, anchor: c.height / 2 }, ...to);
      const dx = target.x - offset.x - cityBounds.x,
        dy = target.y - offset.y - cityBounds.y;
      const limit = Math.max(1, Math.hypot(dx, dy) / cityBounds.radius);
      change({
        x: cityBounds.x + dx / limit,
        y: cityBounds.y + dy / limit,
        scale,
        angle,
      });
    },
    [change],
  );
  function zoom(factor) {
    const c = last.current;
    if (c) transform([c.width / 2, c.height / 2], [c.width / 2, c.height / 2], factor);
  }
  const rotate = useCallback(
    (turn) => {
      const c = last.current;
      if (!c) return;
      const center = [c.width / 2, c.height / 2];
      transform(center, center, 1, turn);
    },
    [transform],
  );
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
    if (!selecting) return;
    function escape(event) {
      if (event.key === 'Escape' && !event.defaultPrevented) toggleDestination();
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [selecting, toggleDestination]);
  useLayoutEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  useLayoutEffect(() => {
    const surface = canvas.current;
    const pointers = new Map();
    let origin,
      rotating = false,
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
            angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
            span: Math.hypot(a[0] - b[0], a[1] - b[1]),
          }
        : { center: a, span: 1, angle: 0 };
    }
    function down(e) {
      if (e.button !== 0 || pointers.size >= 2) return;
      surface.setPointerCapture(e.pointerId);
      origin = local(e);
      rotating = e.pointerType === 'mouse' && e.shiftKey;
      drag = rotating || pointers.size > 0;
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
      if (rotating) {
        rotate(((after.center[0] - before.center[0]) * Math.PI) / 360);
        return;
      }
      const delta = after.angle - before.angle;
      transform(
        before.center,
        after.center,
        Math.max(1, after.span) / Math.max(1, before.span),
        Math.atan2(Math.sin(delta), Math.cos(delta)),
      );
    }
    function up(e) {
      if (!pointers.delete(e.pointerId) || drag || !last.current?.selecting) return;
      const c = last.current;
      const end = snapDestination(
        world(c, ...local(e)),
        (e.pointerType === 'touch' ? 12 : 6) / c.scale,
      );
      if (!end) {
        setNotice('Choose a point on a road');
        return;
      }
      onRoute(end, (ok) =>
        setNotice(
          ok
            ? 'Destination · ' + (end.street.name || 'Selected road')
            : 'Choose a destination with a route onward',
        ),
      );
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
  }, [canvas, playback, onRoute, transform, rotate]);
  return {
    camera,
    zoom,
    rotate,
    overview,
    follow: () => change(null),
    notice,
    selecting,
    toggleDestination,
  };
}
