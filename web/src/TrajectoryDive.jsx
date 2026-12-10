import { useLayoutEffect, useRef, useState } from 'react';
import { createTrajectoryDive } from './trajectoryDive.js';

const follow = { orbit: 0, tilt: 0, distance: null };
const clampDistance = (distance) => Math.max(0.5, Math.min(500, distance));

export default function TrajectoryDive({
  tracks,
  bounds,
  hull,
  frame,
  descent,
  interactive,
  viewport,
  onError,
  onReady,
}) {
  const canvas = useRef(null);
  const scene = useRef(null);
  const current = useRef(null);
  const pointers = useRef(new Map());
  const [controls, setControls] = useState(follow);
  current.current = { frame, descent, controls };

  useLayoutEffect(() => {
    const element = canvas.current;
    let renderer;
    try {
      renderer = createTrajectoryDive(element, tracks, bounds, hull);
      scene.current = renderer;
    } catch (error) {
      onError(error);
      return;
    }

    function resize() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      element.width = Math.max(1, Math.round(element.clientWidth * ratio));
      element.height = Math.max(1, Math.round(element.clientHeight * ratio));
      const { frame, descent, controls } = current.current;
      renderer.render(frame, descent, controls);
    }
    function lost(event) {
      event.preventDefault();
      onError(new Error('WebGL context lost'));
    }

    const observer = new ResizeObserver(resize);
    observer.observe(element);
    element.addEventListener('webglcontextlost', lost);
    resize();
    onReady();
    return () => {
      observer.disconnect();
      element.removeEventListener('webglcontextlost', lost);
      renderer.dispose();
      scene.current = null;
    };
  }, [tracks, bounds, hull, onError, onReady]);

  useLayoutEffect(() => {
    scene.current?.render(frame, descent, controls);
  }, [frame, descent, controls]);

  useLayoutEffect(() => {
    if (!interactive) return;
    const element = canvas.current;
    const activePointers = pointers.current;

    function zoom(event) {
      if (event.deltaY === 0) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
      const scale = Math.exp(event.deltaY * unit * 0.002);
      setControls((view) => ({
        ...view,
        distance: clampDistance((view.distance ?? scene.current?.getDistance() ?? 14) * scale),
      }));
    }

    element.addEventListener('wheel', zoom, { passive: false });
    return () => {
      element.removeEventListener('wheel', zoom);
      for (const id of activePointers.keys()) {
        if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
      }
      activePointers.clear();
    };
  }, [interactive]);

  function startGesture(event) {
    const active = pointers.current;
    if (!interactive || active.size >= 2) return;
    if (event.pointerType !== 'touch' && (event.pointerType !== 'mouse' || event.button !== 0)) {
      return;
    }
    active.set(event.pointerId, [event.clientX, event.clientY]);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveGesture(event) {
    const active = pointers.current;
    const previous = active.get(event.pointerId);
    if (!interactive || !previous) return;
    const [x, y] = previous;
    const { clientX, clientY } = event;
    active.set(event.pointerId, [clientX, clientY]);

    if (active.size === 2) {
      const [[firstId, first], [, second]] = active;
      const [otherX, otherY] = firstId === event.pointerId ? second : first;
      const before = Math.hypot(x - otherX, y - otherY);
      const after = Math.hypot(clientX - otherX, clientY - otherY);
      if (before > 0 && after > 0) {
        setControls((view) => ({
          ...view,
          distance: clampDistance(
            ((view.distance ?? scene.current?.getDistance() ?? 14) * before) / after,
          ),
        }));
      }
      return;
    }

    setControls((view) => ({
      ...view,
      orbit: view.orbit - (clientX - x) * 0.008,
      tilt: Math.max(-45, Math.min(70, view.tilt + (clientY - y) * 0.25)),
    }));
  }

  function endGesture(event) {
    pointers.current.delete(event.pointerId);
  }

  return (
    <figure className="trajectory-chase">
      <section className="trajectory-chase-viewport" ref={viewport}>
        <canvas
          ref={canvas}
          data-interactive={interactive || undefined}
          role="img"
          aria-label="Cars start together and follow their recorded paths"
          onPointerDown={startGesture}
          onPointerMove={moveGesture}
          onPointerUp={endGesture}
          onPointerCancel={endGesture}
          onLostPointerCapture={endGesture}
        />
      </section>
    </figure>
  );
}
