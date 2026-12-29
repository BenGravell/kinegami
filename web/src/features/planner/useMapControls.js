import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { cityBounds, snapDestination } from './city.js';
import { egoCamera, mapCamera } from './stockholmAtlas.js';

function rotateOffset(x, y, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

function world(camera, u, v) {
  const { width, anchor, angle, scale, x, y } = camera;
  const offset = rotateOffset((u - width / 2) / scale, (v - anchor) / scale, -angle);
  return { x: x + offset.x, y: y + offset.y };
}

function relativePose(pose, ego) {
  const offset = rotateOffset(pose.x - ego.x, pose.y - ego.y, ego.angle);
  return { ...offset, angle: pose.angle - ego.angle, scale: pose.scale };
}

function worldPose(pose, ego) {
  const offset = rotateOffset(pose.x, pose.y, -ego.angle);
  return {
    x: ego.x + offset.x,
    y: ego.y + offset.y,
    angle: ego.angle + pose.angle,
    scale: pose.scale,
  };
}

function isCentered(pose, ego) {
  const distance = Math.hypot(pose.x - ego.x, pose.y - ego.y) * pose.scale;
  const turn = pose.angle - ego.angle;
  return distance <= 8 && Math.cos(turn) >= Math.cos(Math.PI / 60);
}

export default function useMapControls(canvas, paint, playback, onRoute, cancelRoute) {
  const view = useRef(null);
  const last = useRef(null);
  const [locked, setLocked] = useState(true);
  const [centered, setCentered] = useState(false);
  const [notice, setNotice] = useState('');
  const [selecting, setSelecting] = useState(null);
  function camera(frame, width, height, intro) {
    const manual = view.current;
    const ego = egoCamera(frame.ego, height, manual?.pose.scale);
    let c = mapCamera(ego, width, height, intro);
    if (manual) c = manual.locked ? worldPose(manual.pose, ego) : manual.pose;
    const aligned = isCentered(c, ego);
    if (aligned !== last.current?.aligned) setCentered(aligned);
    last.current = {
      ...c,
      ego,
      egoState: frame.ego,
      aligned,
      width,
      height,
      anchor: height / 2,
      radius: Math.hypot(width, height) / (2 * c.scale),
      manual: !!manual,
      selecting,
    };
    return last.current;
  }
  const change = useCallback(
    (pose, lock = view.current?.locked ?? true) => {
      playback.current.intro = 1;
      view.current = pose
        ? {
            locked: lock,
            pose: lock
              ? relativePose(
                  pose,
                  egoCamera(last.current.egoState, last.current.height, pose.scale),
                )
              : pose,
          }
        : null;
      setLocked(lock);
      paint.current?.();
    },
    [paint, playback],
  );
  const toggleSelection = useCallback(
    (mode) => {
      const next = selecting === mode ? null : mode;
      if (selecting) cancelRoute();
      if (next && locked && last.current) {
        const { x, y, angle, scale } = last.current;
        change({ x, y, angle, scale }, false);
      }
      setNotice(next === 'teleport' ? 'Choose a road to teleport to' : '');
      setSelecting(next);
    },
    [selecting, cancelRoute, locked, change],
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
  function toggleLock() {
    const c = last.current;
    if (!c) return;
    const { x, y, angle, scale } = c;
    change({ x, y, angle, scale }, !locked);
  }
  function center() {
    const c = last.current;
    if (!c) return;
    // Return from the city overview at driving scale.
    const scale = c.scale < 1 ? egoCamera(c.egoState, c.height).scale : c.scale;
    change(egoCamera(c.egoState, c.height, scale), true);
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
      change(
        {
          x: cityBounds.x,
          y: cityBounds.y,
          scale: Math.min(c.width, c.height) / (2.1 * cityBounds.radius),
          angle: 0,
        },
        false,
      );
  }
  useLayoutEffect(() => {
    if (!selecting) return;
    function escape(event) {
      if (event.key === 'Escape' && !event.defaultPrevented) toggleSelection(null);
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [selecting, toggleSelection]);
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
      // Match the integer canvas dimensions even when layout uses fractional pixels.
      return [
        ((event.clientX - rect.left) * surface.clientWidth) / rect.width,
        ((event.clientY - rect.top) * surface.clientHeight) / rect.height,
      ];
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
      const rightMouse = e.pointerType === 'mouse' && e.button === 2;
      if ((!rightMouse && e.button !== 0) || pointers.size >= 2 || (rightMouse && pointers.size))
        return;
      surface.setPointerCapture(e.pointerId);
      origin = local(e);
      rotating = rightMouse;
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
      const point = snapDestination(
        world(c, ...local(e)),
        (e.pointerType === 'touch' ? 12 : 6) / c.scale,
      );
      if (!point) {
        setNotice('Choose a point on a road');
        return;
      }
      const teleport = c.selecting === 'teleport';
      onRoute(point, teleport, (ok) => {
        if (!ok) {
          setNotice(
            teleport
              ? 'Choose a road with a route to your destination'
              : 'Choose a destination with a route onward',
          );
          return;
        }
        setSelecting(null);
        if (teleport) change(null, true);
        const label = teleport ? 'Teleported to' : 'Destination';
        setNotice(label + ' · ' + (point.street.name || 'Selected road'));
      });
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
      contextmenu: (e) => e.preventDefault(),
      wheel,
    };
    for (const [type, fn] of Object.entries(events))
      surface.addEventListener(type, fn, { passive: false });
    return () => {
      for (const [type, fn] of Object.entries(events)) surface.removeEventListener(type, fn);
    };
  }, [canvas, playback, onRoute, transform, rotate, change]);
  const instruction = {
    destination: 'Click or tap an unhatched road to set a destination.',
    teleport: 'Click or tap an unhatched road to teleport the car.',
  };
  return {
    camera,
    locked,
    toggleLock,
    centered,
    center,
    overview,
    follow: () => change(null, true),
    notice,
    selecting,
    instruction: instruction[selecting] ?? 'Use Choose destination or Teleport to select a road.',
    toggleSelection,
    setSelecting,
  };
}
