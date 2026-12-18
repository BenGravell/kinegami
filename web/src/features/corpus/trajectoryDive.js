import { cameraFor } from '../../visualization/trajectoryCamera.js';
import {
  ease,
  mix,
  trajectoryHeadings,
  trajectoryPose,
} from '../../visualization/trajectoryPose.js';
import {
  hullColor,
  hullFillOpacity,
  hullOutlineOpacity,
  trajectoryWidth,
} from '../../visualization/cartesianPlot.js';
import earcut from 'earcut';

const vertexSource = `#version 300 es
in vec3 a_position;
in vec4 a_color;
uniform vec3 u_eye;
uniform vec3 u_right;
uniform vec3 u_up;
uniform vec3 u_forward;
uniform vec2 u_lens;
uniform vec4 u_model;
out vec3 v_world;
out vec4 v_color;
void main() {
  vec3 p = vec3(
    a_position.x * u_model.z - a_position.y * u_model.w + u_model.x,
    a_position.x * u_model.w + a_position.y * u_model.z + u_model.y,
    a_position.z
  );
  vec3 offset = p - u_eye;
  float z = dot(offset, u_forward);
  // Perspective clip space with a 0.3 m near plane and a 1 km far plane.
  gl_Position = vec4(dot(offset, u_right) * u_lens.x,
                    dot(offset, u_up) * u_lens.y, z * 1.0006 - 0.60018, z);
  v_world = p;
  v_color = a_color;
}`;

const fragmentSource = `#version 300 es
precision highp float;
uniform vec3 u_eye;
uniform float u_fog;
uniform float u_floor;
uniform float u_alpha;
in vec3 v_world;
in vec4 v_color;
out vec4 fragColor;

float grid(vec2 cell, float interval) {
  vec2 coord = cell / interval;
  vec2 distanceToLine = abs(fract(coord - 0.5) - 0.5) / max(fwidth(coord), 0.0001);
  return 1.0 - clamp(min(distanceToLine.x, distanceToLine.y), 0.0, 1.0);
}

void main() {
  vec3 color = v_color.rgb;
  if (u_floor > 0.0) {
    float minor = grid(v_world.xy, 5.0) * u_floor;
    float major = grid(v_world.xy, 25.0) * u_floor;
    color -= minor * vec3(0.048, 0.048, 0.048) + major * vec3(0.086, 0.086, 0.086);
  }
  float distanceToEye = length((v_world - u_eye).xy);
  float fog = 1.0 - exp(-distanceToEye * u_fog);
  fragColor = vec4(mix(color, vec3(1.0), fog), v_color.a * u_alpha);
}`;

function triangle(vertices, a, b, c, color) {
  for (const point of [a, b, c]) vertices.push(...point, ...color);
}

function quad(vertices, a, b, c, d, color) {
  triangle(vertices, a, b, c, color);
  triangle(vertices, a, c, d, color);
}

function fan(vertices, ring, color) {
  for (let i = 1; i < ring.length - 1; i++) {
    triangle(vertices, ring[0], ring[i], ring[i + 1], color);
  }
}

function loft(vertices, base, top, faceColor, roofColor) {
  for (let edge = 0; edge < base.length; edge++) {
    const next = (edge + 1) % base.length;
    quad(vertices, base[edge], base[next], top[next], top[edge], faceColor(edge));
  }
  fan(vertices, top, roofColor);
}

function ghostCar(tint) {
  const vertices = [];
  const shaded = (light, alpha, white = 0) => [
    ...tint.map((channel) => mix(channel * light, 1, white)),
    alpha,
  ];
  const body = [
    [-2.18, -0.64],
    [-1.85, -0.9],
    [1.71, -0.9],
    [2.26, -0.6],
    [2.26, 0.6],
    [1.71, 0.9],
    [-1.85, 0.9],
    [-2.18, 0.64],
  ];
  const lower = body.map(([x, y]) => [x * 0.98, y * 0.98, 0.28]);
  const belt = body.map(([x, y]) => [x, y, 0.68 - Math.max(0, x) * 0.05]);
  const deck = body.map(([x, y]) => [x * 0.92, y * 0.9, 0.88 - Math.max(0, x) * 0.07]);
  loft(
    vertices,
    lower,
    belt,
    (edge) => shaded(edge % 2 ? 0.55 : 0.72, 0.51, 0.12),
    shaded(0.5, 0.5),
  );
  loft(
    vertices,
    belt,
    deck,
    (edge) => shaded(edge % 2 ? 0.9 : 1, 0.62, 0.25),
    shaded(0.92, 0.6, 0.2),
  );

  const windows = [
    [-1.42, -0.73, 0.87],
    [1.16, -0.71, 0.8],
    [1.16, 0.71, 0.8],
    [-1.42, 0.73, 0.87],
  ];
  const roof = [
    [-0.91, -0.58, 1.43],
    [0.46, -0.55, 1.39],
    [0.46, 0.55, 1.39],
    [-0.91, 0.58, 1.43],
  ];
  const glass = [0.06, 0.15, 0.23, 0.66];
  loft(
    vertices,
    windows,
    roof,
    (edge) => (edge === 3 ? [0.18, 0.32, 0.42, 0.61] : glass),
    shaded(1, 0.7, 0.32),
  );

  for (const side of [-1, 1]) {
    const a = side * 0.39;
    const b = side * 0.66;
    quad(
      vertices,
      [-2.19, a, 0.48],
      [-2.19, a, 0.64],
      [-2.19, b, 0.64],
      [-2.19, b, 0.48],
      shaded(1, 0.82, 0.58),
    );
  }
  for (const x of [-1.34, 1.37]) {
    for (const side of [-1, 1]) {
      const rim = (angle, distance, radius) => [
        x + Math.cos(angle) * radius,
        side * distance,
        0.34 + Math.sin(angle) * radius,
      ];
      for (let sideIndex = 0; sideIndex < 9; sideIndex++) {
        const angle = (sideIndex * Math.PI * 2) / 9;
        const next = ((sideIndex + 1) * Math.PI * 2) / 9;
        const tire = [0.045, 0.068, 0.1, 0.75];
        quad(
          vertices,
          rim(angle, 0.72, 0.34),
          rim(next, 0.72, 0.34),
          rim(next, 1, 0.34),
          rim(angle, 1, 0.34),
          tire,
        );
        triangle(
          vertices,
          [x, side * 1.005, 0.34],
          rim(angle, 1.005, 0.34),
          rim(next, 1.005, 0.34),
          tire,
        );
        triangle(
          vertices,
          [x, side * 1.01, 0.34],
          rim(angle, 1.01, 0.19),
          rim(next, 1.01, 0.19),
          shaded(0.8, 0.8, 0.15),
        );
      }
    }
  }
  return vertices;
}

function route(vertices, path, headings, width, tint, alpha, z) {
  const edge = (i, side) => [
    path[i][0] - Math.sin(headings[i]) * side * width,
    path[i][1] + Math.cos(headings[i]) * side * width,
    z,
  ];
  const color = [...tint, alpha];
  for (let i = 1; i < path.length; i++) {
    quad(vertices, edge(i - 1, -1), edge(i, -1), edge(i, 1), edge(i - 1, 1), color);
  }
}

function makeProgram(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertexSource],
    [gl.FRAGMENT_SHADER, fragmentSource],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      gl.deleteProgram(program);
      throw new Error(message);
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(message);
  }
  return program;
}

export function createTrajectoryDive(canvas, tracks, bounds, hull) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: false,
  });
  if (!gl) throw new Error('WebGL 2 is unavailable');
  const program = makeProgram(gl);
  gl.useProgram(program);
  const uniforms = Object.fromEntries(
    ['eye', 'right', 'up', 'forward', 'lens', 'model', 'fog', 'floor', 'alpha'].map((name) => [
      name,
      gl.getUniformLocation(program, `u_${name}`),
    ]),
  );
  const position = gl.getAttribLocation(program, 'a_position');
  const color = gl.getAttribLocation(program, 'a_color');
  const meshes = [];

  function mesh(vertices) {
    const buffer = gl.createBuffer();
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 28, 0);
    gl.vertexAttribPointer(color, 4, gl.FLOAT, false, 28, 12);
    gl.enableVertexAttribArray(position);
    gl.enableVertexAttribArray(color);
    const data = { buffer, vao, count: vertices.length / 7 };
    meshes.push(data);
    return data;
  }

  const floor = [];
  const {
    min: [minX, minY],
    max: [maxX, maxY],
  } = bounds;
  const padding = 700;
  quad(
    floor,
    [minX - padding, minY - padding, -0.06],
    [maxX + padding, minY - padding, -0.06],
    [maxX + padding, maxY + padding, -0.06],
    [minX - padding, maxY + padding, -0.06],
    [1, 1, 1, 1],
  );
  const floorMesh = mesh(floor);
  const hullVertices = [];
  const hullRing = hull?.length >= 3 ? hull.map(([x, y]) => [x, y, -0.048]) : [];
  const hullTint = hullColor.map((value) => value / 255);
  const hullIndices = earcut(hullRing.flatMap(([x, y]) => [x, y]));
  for (let i = 0; i < hullIndices.length; i += 3) {
    triangle(hullVertices, ...hullIndices.slice(i, i + 3).map((index) => hullRing[index]), [
      ...hullTint,
      hullFillOpacity,
    ]);
  }
  const hullMesh = mesh(hullVertices);
  const hullOutline = mesh(
    hullRing.flatMap((point) => [...point, ...hullTint, hullOutlineOpacity]),
  );
  const gridMesh = mesh(
    [
      [bounds.grid, [0.42, 0.53, 0.64, 0.36]],
      [bounds.axes, [0.65, 0.75, 0.84, 0.65]],
    ].flatMap(([lines, color]) =>
      lines.flatMap(({ from, to }) => [...from, -0.035, ...color, ...to, -0.035, ...color]),
    ),
  );
  const paths = [];
  const cars = tracks.map(({ path, color }) => {
    const tint = color.map((value) => value / 255);
    const headings = trajectoryHeadings(path);
    route(paths, path, headings, trajectoryWidth(bounds, 1) / 2, tint, 0.78, 0);
    return { path, headings, body: mesh(ghostCar(tint)) };
  });
  const pathMesh = mesh(paths);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  function draw(data, mode = gl.TRIANGLES) {
    gl.bindVertexArray(data.vao);
    gl.drawArrays(mode, 0, data.count);
  }

  let cameraDistance;
  return {
    getDistance: () => cameraDistance,
    render(frame, descent, controls) {
      const { width, height } = canvas;
      if (!width || !height || !cars.length) return;
      const poses = cars.map(({ path, headings }) => trajectoryPose(path, headings, frame));
      const playback = frame / Math.max(1, cars[0].path.length - 1);
      const camera = cameraFor(poses, bounds, width, height, descent, playback, controls);
      cameraDistance = camera.distance;
      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform3fv(uniforms.eye, camera.eye);
      gl.uniform3fv(uniforms.up, camera.up);
      gl.uniform3fv(uniforms.right, camera.right);
      gl.uniform3fv(uniforms.forward, camera.forward);
      gl.uniform2fv(uniforms.lens, camera.lens);
      gl.uniform1f(uniforms.fog, mix(0.002, 0.007, descent));
      gl.uniform4f(uniforms.model, 0, 0, 1, 0);
      gl.uniform1f(uniforms.alpha, 1);
      gl.uniform1f(uniforms.floor, descent);
      draw(floorMesh);

      gl.depthMask(false);
      // Composite the ground layers in order so they cannot fight the floor's depth.
      gl.disable(gl.DEPTH_TEST);
      gl.uniform1f(uniforms.floor, 0);
      gl.uniform1f(uniforms.fog, 0.0015);
      draw(hullMesh);
      gl.uniform1f(uniforms.alpha, 1 - descent);
      draw(gridMesh, gl.LINES);
      gl.uniform1f(uniforms.alpha, 1);
      draw(hullOutline, gl.LINE_LOOP);
      draw(pathMesh);
      gl.enable(gl.DEPTH_TEST);
      // Draw the farthest translucent car first so nearby cars can overlap it.
      const order = poses.map(([x, y], i) => ({
        i,
        depth: x * camera.forward[0] + y * camera.forward[1],
      }));
      order.sort((a, b) => b.depth - a.depth);
      for (const { i } of order) {
        const [x, y, heading] = poses[i];
        const overlap = poses.reduce(
          (sum, [otherX, otherY], j) =>
            j === i ? sum : sum + 1 - ease(0, 3.5, Math.hypot(x - otherX, y - otherY)),
          0,
        );
        gl.uniform1f(uniforms.alpha, 1 / (1 + overlap * 0.36));
        gl.uniform4f(uniforms.model, x, y, Math.cos(heading), Math.sin(heading));
        draw(cars[i].body);
      }
    },
    dispose() {
      for (const { buffer, vao } of meshes) {
        gl.deleteBuffer(buffer);
        gl.deleteVertexArray(vao);
      }
      gl.deleteProgram(program);
    },
  };
}
