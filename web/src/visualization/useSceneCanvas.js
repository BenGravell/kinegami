import { useLayoutEffect, useRef } from 'react';
import { sceneColors } from './trajectoryDrawing.js';

// Keep resize repaints working even when the simulation is paused.
export default function useSceneCanvas(draw) {
  const canvas = useRef(null);
  const render = useRef(null);
  useLayoutEffect(() => {
    render.current = draw;
    repaint(canvas.current, draw);
  }, [draw]);
  useLayoutEffect(() => {
    const surface = canvas.current;
    const observer = new ResizeObserver(() => repaint(surface, render.current));
    observer.observe(surface);
    return () => observer.disconnect();
  }, []);
  return canvas;
}

function repaint(surface, draw) {
  const { clientWidth: width, clientHeight: height } = surface;
  if (!width || !height) return;
  draw(prepareCanvas(surface, width, height), sceneColors(surface), width, height);
}

export function prepareCanvas(surface, width, height, maxPixelRatio = Infinity) {
  const ratio = Math.min(window.devicePixelRatio || 1, maxPixelRatio);
  const w = Math.round(width * ratio);
  const h = Math.round(height * ratio);
  if (surface.width !== w || surface.height !== h) {
    surface.width = w;
    surface.height = h;
  }
  const ctx = surface.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return ctx;
}
