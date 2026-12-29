import { city, cityBounds, visibleCorners } from '../cityMap.js';
import { visibleStreets } from '../mission.js';
import { roadGutter, roadLevels, roadTile } from '../roadTiles.js';
import { blend } from '../mapDetail.js';
const assets = import.meta.glob('../atlas/**/*.webp', { eager: true, import: 'default' });
const atlasImage = (name) => assets['../atlas/' + name + '.webp'];

// Each grid uses the original atlas's world extent, source resolution and gutter.
function grid(id, x, y, size, count, pixels, gutter = 0) {
  return {
    id,
    x,
    y,
    size,
    count,
    pixels,
    gutter,
    url: (i, j) => atlasImage(count === 1 ? id : id + i + '-' + j),
  };
}
const terrain = [
  grid('city/wide', -3840, -8960, 13056, 1, 1088),
  grid('city/overview', -3840, -8960, 13056, 1, 3264),
  grid('city/middle/', -3840, -8960, 1536, 9, 1536, 2),
  grid('city/', -3840, -8960, 768, 17, 2304, 6),
  grid('overview', 1536, -640, 2304, 1, 1024),
  grid('middle', 1536, -640, 2304, 1, 2304),
  grid('', 1536, -640, 384, 6, 1152, 2),
];
const masks = roadLevels.map(({ count, scale }, level) => {
  const tile = roadTile(level, 0, 0);
  return grid(
    count === 1 ? tile.name : 'roads/' + level + '-',
    tile.x,
    tile.y,
    tile.size,
    count,
    tile.size * scale,
    roadGutter,
  );
});

// Cache the street geometry until the camera leaves the padded window.
export function createScene() {
  let streetWindow;
  function streets(camera, road) {
    const { x, y, radius } = camera;
    if (
      streetWindow?.road === road &&
      Math.hypot(x - streetWindow.x, y - streetWindow.y) + radius <= streetWindow.radius
    ) {
      return streetWindow;
    }
    const extent = radius + 96;
    const visible = [
      ...visibleStreets(city, camera, extent),
      ...visibleCorners(camera, extent),
      ...visibleStreets({ streets: road.cutouts ?? [] }, camera, extent),
    ];
    streetWindow = {
      x,
      y,
      radius: extent,
      road,
      paths: visible,
      stripes: visible.flatMap((street) => street.stripes).filter((points) => points.length > 1),
    };
    return streetWindow;
  }

  return function scene(camera, road, visibility, detail, colors) {
    const { x, y, radius, angle, scale, width, height, anchor } = camera;
    const grids = [];
    function add(grid, opacity) {
      if (
        opacity &&
        x + radius >= grid.x &&
        y + radius >= grid.y &&
        x - radius <= grid.x + grid.size * grid.count &&
        y - radius <= grid.y + grid.size * grid.count
      )
        grids.push({ grid, opacity });
    }
    if (visibility.city) {
      const wide = blend(scale, 0.095, 0.16);
      if (wide < 1) add(terrain[0], 1);
      add(terrain[1], wide);
      const full = blend(scale, 0.58, 0.85);
      const localDetail = blend(scale, 0.7, 1);
      const sheet = terrain[6];
      const edge = sheet.size * sheet.count - 16;
      const local =
        x - radius > sheet.x + 16 &&
        x + radius < sheet.x + edge &&
        y - radius > sheet.y + 16 &&
        y + radius < sheet.y + edge;
      if (!local) {
        if (full < 1) add(terrain[2], blend(scale, 0.19, 0.29));
        add(terrain[3], full);
      }
      const middle = blend(scale, 0.24, 0.37) * (1 - localDetail);
      if (middle < 1) add(terrain[4], 1);
      add(terrain[5], middle);
      add(terrain[6], localDetail);
    }
    if (visibility.road && detail < 1) {
      const zoom = Math.max(0, Math.log2(scale / roadLevels[0].scale));
      const level = Math.min(masks.length - 1, Math.floor(zoom));
      const mix = level + 1 < masks.length ? blend(zoom - level, 0.2, 0.8) : 0;
      add(masks[level], (1 - detail) * (1 - mix));
      if (mix) add(masks[level + 1], (1 - detail) * mix);
    }
    const offset = (height / 2 - anchor) / scale;
    const center = [x + offset * Math.sin(angle), y + offset * Math.cos(angle)];
    return {
      width,
      height,
      scale,
      angle,
      center,
      grids,
      colors,
      radius,
      city: visibility.city,
      showHatching: visibility.road && camera.selecting,
      streets: detail && (visibility.road || visibility.markings) ? streets(camera, road) : null,
      road: visibility.road ? detail : 0,
      markings: visibility.markings ? detail : 0,
    };
  };
}

export function clipMap(target, camera) {
  const { x, y, width, anchor, scale, angle } = camera;
  const dx = (cityBounds.x - x) * scale;
  const dy = (cityBounds.y - y) * scale;
  const u = width / 2 + dx * Math.cos(angle) - dy * Math.sin(angle);
  const v = anchor + dx * Math.sin(angle) + dy * Math.cos(angle);
  target.style.clipPath = `circle(${cityBounds.radius * scale}px at ${u}px ${v}px)`;
}
