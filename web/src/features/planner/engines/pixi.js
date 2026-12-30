import {
  Container,
  Graphics,
  ImageSource,
  Rectangle,
  Sprite,
  Texture,
  WebGLRenderer,
} from 'pixi.js';
import { streetWidth } from '../cityMap.js';
import { cityRoadBorder, traceSurface } from '../streetProfiles.js';
import { createScenery } from '../stockholmScenery.js';
import { createDestinationHatching } from './destinationHatching.js';

function visibleTiles({ grids, bounds }) {
  const tiles = [];
  for (const { grid, opacity } of grids) {
    const { x, y, size, count, pixels, gutter } = grid;
    const firstX = Math.max(0, Math.floor((bounds.left - x) / size));
    const firstY = Math.max(0, Math.floor((bounds.top - y) / size));
    const lastX = Math.min(count - 1, Math.floor((bounds.right - x) / size));
    const lastY = Math.min(count - 1, Math.floor((bounds.bottom - y) / size));
    for (let j = firstY; j <= lastY; j++) {
      for (let i = firstX; i <= lastX; i++) {
        const url = grid.url(i, j);
        if (url)
          tiles.push({
            url,
            name: grid.id + i + '-' + j,
            mask: grid.id.startsWith('roads/'),
            x: x + size * i,
            y: y + size * j,
            size,
            opacity,
            pixels,
            gutter,
          });
      }
    }
  }
  return tiles;
}

function paths(lines, color, extra) {
  const graphics = new Graphics();
  for (const street of lines) {
    if (street.surface) {
      traceSurface(graphics, street, extra / 2);
      graphics.fill({ color });
      continue;
    }
    graphics.poly(street.points.flat(), false).stroke({
      color,
      width: streetWidth(street) + extra,
      cap: 'round',
      join: 'round',
    });
  }
  return graphics;
}

// Pixi Graphics has solid strokes. Build the two-metre dashes once per
// street window and submit them as one path, keeping phase across bends.
function laneMarkings(stripes, color) {
  const graphics = new Graphics();
  for (const points of stripes) {
    let remaining = 2;
    let on = true;
    graphics.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1];
      const [dx, dy] = [points[i][0] - x, points[i][1] - y];
      const length = Math.hypot(dx, dy);
      let distance = 0;
      while (distance < length) {
        const step = Math.min(remaining, length - distance);
        distance += step;
        const u = x + (dx * distance) / length;
        const v = y + (dy * distance) / length;
        if (on) graphics.lineTo(u, v);
        else graphics.moveTo(u, v);
        remaining -= step;
        if (remaining <= 1e-8) {
          on = !on;
          remaining = 2;
        }
      }
    }
  }
  return graphics.stroke({ color, width: 0.13, cap: 'round', join: 'round' });
}

export async function createRenderer(host) {
  const renderer = new WebGLRenderer();
  await renderer.init({
    width: 1,
    height: 1,
    resolution: devicePixelRatio,
    autoDensity: true,
    antialias: true,
    backgroundAlpha: 0,
  });
  host.append(renderer.canvas);
  const world = new Container();
  const terrain = world.addChild(new Container());
  const masks = world.addChild(new Container());
  const scenery = createScenery(world, render);
  const roads = world.addChild(new Container());
  const hatching = world.addChild(new Container());
  let destinations;
  const sprites = new Map();
  let streets;
  let city;
  let disposed = false;
  function render() {
    if (disposed) return;
    // Once vector detail covers the viewport, skip the raster underlay.
    terrain.visible = !scenery.covered();
    renderer.render(world);
  }

  return {
    draw(frame) {
      const { width, height, center, angle, scale, colors } = frame;
      if (renderer.screen.width !== width || renderer.screen.height !== height) {
        renderer.resize(width, height);
      }
      world.position.set(width / 2, height / 2);
      world.pivot.set(...center);
      world.rotation = angle;
      world.scale.set(scale);
      const active = new Set();
      const visible = visibleTiles(frame);
      for (const { url, x, y, size, opacity, pixels, gutter, mask } of visible) {
        const tiles = mask ? masks : terrain;
        active.add(url);
        if (!sprites.has(url)) {
          const sprite = new Sprite();
          sprite.isRoadMask = mask;
          sprite.position.set(x, y);
          sprites.set(url, sprite);
          tiles.addChild(sprite);
          const image = new Image();
          image.src = url;
          image
            .decode()
            .then(() => {
              if (sprite.destroyed) return;
              sprite.texture = new Texture({
                source: new ImageSource({
                  resource: image,
                  autoGenerateMipmaps: !mask && pixels / size > 1,
                }),
                frame: new Rectangle(gutter, gutter, pixels, pixels),
              });
              sprite.width = sprite.height = size;
              render();
            })
            .catch(() => {
              if (!sprite.destroyed) console.warn('Unable to decode map tile', url);
            });
        }
        const sprite = sprites.get(url);
        sprite.alpha = opacity;
        tiles.setChildIndex(sprite, tiles.children.length - 1);
      }
      for (const [name, sprite] of sprites) {
        if (!active.has(name)) {
          sprite.visible = false;
          if (!frame.city && !sprite.isRoadMask) continue;
          sprite.destroy({ texture: true, textureSource: true });
          sprites.delete(name);
        } else sprite.visible = true;
      }
      scenery.draw(frame, visible);
      if (frame.streets !== streets || frame.city !== city) {
        streets = frame.streets;
        city = frame.city;
        for (const child of roads.removeChildren()) child.destroy();
        if (streets) {
          roads.addChild(
            paths(
              streets.paths,
              city ? cityRoadBorder.color : colors.border,
              2 * cityRoadBorder.width,
            ),
            paths(streets.paths, colors.surface, 0),
            laneMarkings(streets.stripes, colors.secondary),
          );
        }
      }
      if (streets) {
        roads.children[0].alpha = frame.road;
        roads.children[1].alpha = frame.road ? 1 : 0;
        roads.children[2].alpha = frame.markings * 0.65;
      }
      hatching.visible = frame.showHatching;
      if (hatching.visible) {
        destinations ??= createDestinationHatching(hatching);
        destinations.draw(frame);
      }
      render();
    },
    dispose() {
      disposed = true;
      scenery.dispose();
      for (const sprite of sprites.values()) sprite.destroy({ texture: true, textureSource: true });
      destinations?.dispose();
      world.destroy({ children: true });
      renderer.destroy();
    },
  };
}
