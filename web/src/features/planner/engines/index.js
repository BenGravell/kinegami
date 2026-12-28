import { clipMap, createScene } from './scene.js';

// The foreground canvas handles gestures and the live simulation overlays.
export function createMap(surface, repaint) {
  const host = document.createElement('section');
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
  surface.before(host);
  const previousPosition = surface.style.position;
  const parent = surface.parentElement;
  const background = parent.style.backgroundColor;
  surface.style.position = 'relative';
  const scene = createScene();
  let renderer;
  let disposed = false;
  import('./pixi.js')
    .then(({ createRenderer }) => createRenderer(host))
    .then((engine) => {
      if (disposed) return engine.dispose();
      renderer = engine;
      surface.dataset.renderer = 'pixi';
      repaint();
    })
    .catch((error) => {
      console.error('Map renderer failed to initialize', error);
      host.remove();
    });

  return {
    draw(camera, road, visibility, detail, colors) {
      parent.style.backgroundColor = colors.panel;
      if (!renderer) return;
      clipMap(host, camera);
      renderer.draw(scene(camera, road, visibility, detail, colors));
    },
    dispose() {
      disposed = true;
      renderer?.dispose();
      host.remove();
      parent.style.backgroundColor = background;
      surface.style.position = previousPosition;
      delete surface.dataset.renderer;
    },
  };
}
