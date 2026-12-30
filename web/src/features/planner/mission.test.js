import test from 'node:test';
import assert from 'node:assert/strict';
import { stockholmRoute, worldPose, startMission, stepMission, streetWidth } from './mission.js';
import {
  laneWidth,
  planHighway,
  setEmergencyMode,
  stepHighway,
  stepTraffic,
  trafficPose,
} from './roadPlanner.js';
import { carLimit, pedestrianLimit } from './destinationActors.js';
import { inSirenSector } from './siren.js';
import { missionFrame } from './missionFrame.js';
import { crosswalkAt } from './cityMap.js';
import stockholmMap from './stockholm.json' with { type: 'json' };
import { carLength, carWidth, rearOverhang } from '../../visualization/carSprite.js';

test('Stockholm mission travels from Route 75 through Slakthusområdet to Hammarbyslussen', () => {
  const { legs, edges, exit, merge } = stockholmRoute;
  assert.deepEqual(
    legs.map(({ name }) => name),
    [
      'Route 75 east · Globen',
      'Exit to Slakthusområdet',
      'Arenavägen',
      'Hallvägen',
      'Slakthusgatan',
      'Styckmästargatan',
      'Hallvägen',
      'Arenavägen',
      'Enskedevägen',
      'Sofielundsmotet',
      'On-ramp to Nynäsvägen',
      'Nynäsvägen north · Hammarbyslussen',
    ],
  );
  assert.ok(edges.every((edge, i) => i === 0 || edge.from === edges[i - 1].to));
  assert.equal(edges[0].street.kind, 'motorway');
  assert.equal(edges.at(-1).street.kind, 'motorway');
  assert.ok(edges.some(({ street }) => street.name === 'Johanneshovsbron'));
  const start = worldPose(stockholmRoute, 0);
  const finish = worldPose(stockholmRoute, stockholmRoute.length);
  assert.ok(Math.cos(start.heading) > 0.9);
  assert.ok(Math.sin(finish.heading) < -0.8);
  // The mapped lock runs from [2704.8, -348.6] to [2819.6, -384.5].
  // Stop on Johanneshovsbron just after crossing its north edge.
  assert.ok(Math.hypot(finish.x - 2711.7, finish.y + 361.1) < 5);
  assert.ok(stockholmRoute.samples.length > stockholmRoute.length + 100);
  assert.equal(startMission(legs.length - 1, 'stockholm').ego.station, merge);
  assert.equal(startMission(legs.length, 'stockholm').complete, true);
  let state = startMission(0, 'stockholm');
  assert.equal(state.road, stockholmRoute);
  for (let i = 0; i < 750 && state.distance < exit; i++) {
    state = stepMission(state);
    assert.equal(state.collision, false);
  }
  assert.ok(state.distance >= exit);
  let final = startMission(legs.length - 1, 'stockholm');
  for (let i = 0; i < 1000 && !final.complete; i++) {
    final = stepMission(final);
    assert.equal(final.collision, false);
  }
  assert.ok(final.complete);
  assert.equal(final.distance, stockholmRoute.length);
  assert.equal(final.ego.station, stockholmRoute.length);
  assert.equal(final.ego.speed, 0);
});

test('the rear axle follows Cartesian kinematics through the shifting Nynäsvägen lane', () => {
  const initial = startMission(11);
  const station = 4870;
  const { road } = initial;
  const ego = { ...worldPose(road, station), station, lateral: 0, speed: 20 };
  let state = { ...initial, ego, traffic: [] };
  for (let i = 0; i < 15; i++) {
    const before = state.ego;
    state = stepMission(state);
    const after = state.ego;
    const { speeds, headings } = state.plan.best.rollout;
    assert.equal(after.speed, speeds[1]);
    assert.equal(after.heading, before.heading + headings[1]);
    assert.ok(after.station > before.station);
    assert.deepEqual([after.x, after.y], state.plan.best.worldPoints[1]);
  }
  assert.ok(state.ego.station > 4890);
});

test('traffic and time advance after arrival while the car stays at the destination', () => {
  const arrived = startMission(stockholmRoute.legs.length);
  const next = stepMission(arrived);
  assert.ok(next.complete);
  assert.equal(next.ego.x, arrived.ego.x);
  assert.equal(next.ego.speed, 0);
  assert.ok(next.time > arrived.time);
  assert.ok(next.traffic[0].x > arrived.traffic[0].x);
});

test('traffic leaves the scene at the end of its own mapped road', () => {
  const road = stockholmRoute;
  const end = road.samples.length - 1;
  assert.deepEqual(worldPose(road, end + 100), worldPose(road, end));
  const state = startMission(road.legs.length);
  const car = state.traffic[0];
  state.traffic = [{ ...car, x: end - 0.1 }];
  assert.ok(stepMission(state).traffic.every((other) => other.x < end - 1));

  const through = startMission();
  through.traffic = [{ ...through.traffic[0], x: road.throughLength - 0.1 }];
  const next = stepMission(through);
  assert.ok(next.traffic.every((other) => other.x < road.throughLength - 1));
  assert.equal(next.plan.predictions.length, next.traffic.length);
});

test('oncoming traffic keeps its identity and forecast as it turns off Hallvägen', () => {
  let state = startMission(2);
  const { road } = state;
  const start = road.samples.findIndex((sample) => sample.twoWay);
  const car = { ...state.traffic.find((car) => car.oncoming), id: 1, x: start + 1, speed: 5 };
  const station = start - 28;
  state.ego = { ...state.ego, ...worldPose(road, station), station };
  state.traffic = [car];
  let actor = missionFrame(state).actors[0];
  for (let i = 0; i < 50; i++) {
    state = stepMission(state);
    const next = missionFrame(state).actors.find((a) => a.id === car.id);
    assert.ok(next);
    assert.ok(Math.hypot(next.x - actor.x, next.y - actor.y) < 1.5);
    assert.ok(next.prediction.length > 50);
    assert.equal(state.collision, false);
    actor = next;
  }
  assert.equal(state.traffic[0].track.legs[0].name, 'Arenavägen');
  assert.ok(actor.y > road.samples[start].y + 20);
});

test('a nearby oncoming car stays visible around a bend beyond the route window', () => {
  const state = startMission(4);
  const { road } = state;
  const station = 2374;
  state.ego = { ...state.ego, ...worldPose(road, station), station };
  const car = { ...state.traffic.find((car) => car.oncoming), x: 2253, id: 1 };
  state.traffic = [car];
  const actor = missionFrame(state).actors[0];
  assert.ok(Math.hypot(actor.x - state.ego.x, actor.y - state.ego.y) < 100);
  const next = stepMission(state);
  assert.equal(next.traffic[0].id, car.id);
  assert.ok(next.traffic[0].x < car.x);
  assert.ok(next.plan.predictions[0].length > 0);
});

test('Stockholm follows one-way streets and counterclockwise roundabout arcs', () => {
  const { nodes } = stockholmMap;
  for (const { from, to, street } of stockholmRoute.edges) {
    if (!street.oneWay) continue;
    const index = street.points.indexOf(nodes[from]);
    assert.ok(index >= 0);
    assert.equal(street.points[index + 1], nodes[to], street.name);
  }
  for (const [name, cx, cy, radius] of [
    ['Enskedevägen', 3173.5, 1314.5, 22],
    ['Sofielundsmotet', 3276, 1272, 45],
  ]) {
    const arcs = stockholmRoute.edges.filter(
      ({ from, to, street }) =>
        street.name === name &&
        [from, to].every((id) => Math.hypot(nodes[id][0] - cx, nodes[id][1] - cy) < radius),
    );
    assert.ok(arcs.length > 5, name);
    for (const { from, to, street } of arcs) {
      const [x, y] = nodes[from];
      const [u, v] = nodes[to];
      assert.ok(street.oneWay, name);
      // Map y increases southward, so a negative cross product is counterclockwise.
      assert.ok((x - cx) * (v - cy) - (y - cy) * (u - cx) < 0, name);
    }
  }
});
function distanceToStreet({ x, y }, streets) {
  let nearest = Infinity;
  for (const { points } of streets) {
    for (let i = 1; i < points.length; i++) {
      const [a, b] = points[i - 1];
      const dx = points[i][0] - a,
        dy = points[i][1] - b;
      const t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)));
      nearest = Math.min(nearest, Math.hypot(x - a - t * dx, y - b - t * dy));
    }
  }
  return nearest;
}

function assertOnPavement({ road, ego }, streets) {
  const { x, y, heading } = ego;
  for (const longitudinal of [-rearOverhang, carLength - rearOverhang]) {
    for (const lateral of [-carWidth / 2, carWidth / 2]) {
      const corner = {
        x: x + longitudinal * Math.cos(heading) - lateral * Math.sin(heading),
        y: y + longitudinal * Math.sin(heading) + lateral * Math.cos(heading),
      };
      assert.ok(
        streets.some((street) => distanceToStreet(corner, [street]) <= streetWidth(street) / 2),
        `${road.mission}: vehicle clips the curb at ${ego.station} m`,
      );
    }
  }
}

test('the car stays within the paved Hallvägen to Slakthusgatan turn', () => {
  const junctionLeg = stockholmRoute.legs.findIndex(({ name }) => name === 'Slakthusgatan');
  const junction = stockholmRoute.legs[junctionLeg].s;
  const streets = stockholmRoute.streets.filter(
    ({ name, oneWay }) => !oneWay && ['Hallvägen', 'Slakthusgatan'].includes(name),
  );
  let state = startMission(junctionLeg - 1, 'stockholm');
  for (let i = 0; i < 400 && state.ego.station < junction + 15; i++) {
    state = stepMission(state);
    if (state.ego.station < junction - 15) continue;
    assertOnPavement(state, streets);
    assert.equal(state.collision, false);
  }
  assert.ok(state.ego.station >= junction + 15);
});

test('Stockholm generates bounded traffic and pedestrians at local intersections', () => {
  let state = startMission(2, 'stockholm');
  assert.deepEqual(state.traffic, startMission(2, 'stockholm').traffic);
  assert.notDeepEqual(state.traffic, startMission(2, 'stockholm', undefined, 23).traffic);
  const end = stockholmRoute.legs[9].s;
  const crossings = new Set();
  let crossTraffic = false;
  let slowest = Infinity;
  for (let i = 0; i < 6000 && state.ego.station < end; i++) {
    state = stepMission(state);
    assert.ok(state.traffic.length <= carLimit);
    assert.ok(state.pedestrians.length <= pedestrianLimit);
    assert.equal(state.plan.predictions.length, state.traffic.length);
    assert.equal(state.plan.pedestrianPredictions.length, state.pedestrians.length);
    assert.equal(state.collision, false);
    crossTraffic ||= state.traffic.some((car) => car.junction !== undefined);
    for (const p of state.pedestrians) {
      if (p.startTime === null) continue;
      assert.ok(crosswalkAt(state.road.samples[p.station]));
      crossings.add(p.antagonistic);
      if (p.antagonistic && p.station > state.ego.station && p.station - state.ego.station < 20)
        slowest = Math.min(slowest, state.ego.speed);
    }
  }
  assert.ok(crossTraffic);
  assert.equal(crossings.size, 2);
  assert.ok(slowest < 2);
  assert.ok(state.ego.station >= end, 'ego resumes through the neighborhood');
});

test('the approach stays in the right lane and clears the narrowing ramp entrance', () => {
  for (const road of [stockholmRoute]) {
    let previous = 0;
    for (let d = -70; d <= 100; d++) {
      const s = road.exit + d;
      const ego = worldPose(road, s);
      const rightLane = road.throughPose(s, 0).world;
      const lateral =
        (ego.y - rightLane.y) * Math.cos(rightLane.heading) -
        (ego.x - rightLane.x) * Math.sin(rightLane.heading);
      assert.ok(road.onPavement(s, 0, 0), `ramp approach clips the curb at ${d} m`);
      assert.ok(lateral >= -laneWidth / 2, `left the right lane at ${d} m`);
      assert.ok(lateral >= previous - 0.1, `${road.mission}: moved back toward the highway`);
      if (d <= -20) assert.ok(Math.abs(lateral) < 0.1);
      previous = lateral;
    }
    assert.ok(previous > laneWidth);
    assert.equal(road.samples[Math.ceil(road.exit + 100)].offset, 0);
  }
});

test('all four corners stay on the freeway or ramp through both exits', () => {
  for (const road of [stockholmRoute]) {
    const streets = road.streets.filter(
      ({ kind }) => kind === 'motorway' || kind === 'motorway_link',
    );
    let state = startMission(0, road.mission);
    state.ego.station = road.exit - 40;
    Object.assign(state.ego, worldPose(road, state.ego.station));
    state.ego.speed = road.limitAt(state.ego.station);
    state.traffic = [];
    for (let i = 0; i < 150 && state.ego.station < road.exit + 80; i++) {
      state = stepMission(state);
      assertOnPavement(state, streets);
      assert.equal(state.collision, false);
    }
    assert.ok(state.ego.station >= road.exit + 80);
  }
});

test('the mapped freeway planner overtakes slow traffic and lines up for the ramp', () => {
  let state = startMission();
  const lead = state.traffic[0];
  let movedLeft = false;
  for (let i = 0; i < 750 && state.distance < state.road.exit; i++) {
    state = stepMission(state);
    assert.equal(state.collision, false, 'contact at step ' + i);
    if (state.ego.station < lead.x + lead.speed * state.time && state.ego.lateral < -2.5)
      movedLeft = true;
  }
  assert.ok(movedLeft);
  assert.ok(state.passes >= 2);
  assert.ok(state.distance >= state.road.exit);
  assert.ok(Math.abs(state.ego.lateral) < 0.45);
  assert.ok(state.plan.paths.every(({ lane }) => lane === 0));
});

test('freeway drivers wait for a gap and change one lane at a time', () => {
  const { road, ego, traffic } = startMission();
  const car = { ...traffic[0], nextChange: 0 };
  const blocker = { ...traffic[1], x: car.x, nextChange: 10 };
  const [waiting] = stepTraffic([car, blocker], 0.1, ego, road);
  assert.ok(!waiting.laneChange);
  const [moving] = stepTraffic([waiting], 1, ego, road);
  assert.equal(moving.laneChange.to, -2);
  const { y } = trafficPose(moving, road);
  assert.ok(y < 0 && y > -laneWidth);
  const [finished] = stepTraffic([moving], 3, ego, road);
  assert.equal(finished.lane, -2);
  assert.ok(finished.nextChange > 0);
});

test('the siren reaches 60 metres ahead within the forward sector', () => {
  const ego = { x: 0, y: 0, heading: Math.PI / 2 };
  assert.ok(inSirenSector(ego, { x: 0, y: 60 }));
  assert.ok(!inSirenSector(ego, { x: 0, y: 60.01 }));
  assert.ok(!inSirenSector(ego, { x: 40, y: 10 }));
});

test('drivers keep their pace on a narrow ramp in playback and forecasts', () => {
  const state = startMission(1);
  const { road, ego } = state;
  const car = state.traffic[0];
  assert.equal(road.samples[car.x].halfWidth, laneWidth / 2);
  state.traffic = [car];
  const ordinary = stepMission(state);
  setEmergencyMode(ego, road, true);
  const emergency = stepMission(state);
  assert.ok(!emergency.traffic[0].yielding && !emergency.traffic[0].laneChange);
  assert.equal(emergency.traffic[0].speed, ordinary.traffic[0].speed);
  assert.deepEqual(emergency.plan.predictions[0], ordinary.plan.predictions[0]);
});

test('a single lane allows yielding only when there is room beside the pulled-over car', () => {
  for (const [width, yielding] of [
    [4.8, false],
    [5.2, true],
  ]) {
    const { road, ego } = startMission(
      0,
      'custom',
      {
        nodes: [
          [0, 0],
          [200, 0],
        ],
        segments: [{ kind: 'residential', oneWay: true, width }],
      },
      1,
    );
    setEmergencyMode(ego, road, true);
    const car = { x: 30, lane: 0, speed: 5, targetSpeed: 5 };
    const [next] = stepTraffic([car], 0.1, ego, road);
    assert.equal(next.yielding, yielding);
    assert.equal(!!next.laneChange, yielding);
  }
});

test('a driver stops yielding on entering a narrow section', () => {
  const { road, ego } = startMission(
    0,
    'custom',
    {
      nodes: [
        [0, 0],
        [40, 0],
        [200, 0],
      ],
      segments: [
        { kind: 'residential', oneWay: true, width: 5.2 },
        { kind: 'residential', oneWay: true, width: 3.4 },
      ],
    },
    1,
  );
  setEmergencyMode(ego, road, true);
  let car = { x: 25, lane: 0, speed: 5, targetSpeed: 5 };
  for (let i = 0; i < 50; i++) [car] = stepTraffic([car], 0.1, ego, road);
  assert.equal(car.speed, 0);
  assert.ok(car.yielding);
  const [moving] = stepTraffic([{ ...car, x: 41 }], 0.1, ego, road);
  assert.equal(moving.yielding, false);
  assert.ok(moving.speed > 0);
  assert.equal(moving.laneChange.to, 0);
});

test('the siren makes traffic pull right, stop and wait for the ambulance to clear it', () => {
  const { road, ego, traffic } = startMission();
  setEmergencyMode(ego, road, true);
  ego.speed = 0;
  const car = { ...traffic[1], x: 50, speed: 5, targetSpeed: 5 };
  const [outside, behind] = stepTraffic(
    [
      { ...car, x: 61 },
      { ...car, x: -10 },
    ],
    0.1,
    ego,
    road,
  );
  assert.ok(!outside.yielding && !behind.yielding);
  const forecast = planHighway(ego, [car], road).predictions[0];
  let current = car;
  for (let i = 1; i <= 100; i++) {
    [current] = stepTraffic([current], 0.1, ego, road);
    if (i < forecast.length)
      assert.ok(Math.abs(trafficPose(current, road).y - forecast[i][1]) < 1e-6);
  }
  assert.equal(current.speed, 0);
  assert.ok(trafficPose(current, road).y > 0.5);
  const alongside = { ...ego, station: current.x, ...worldPose(road, current.x, -laneWidth) };
  const [waiting] = stepTraffic([current], 0.1, alongside, road);
  assert.equal(waiting.x, current.x);
  const station = current.x + 10;
  const passed = {
    ...alongside,
    station,
    lateral: -laneWidth,
    ...worldPose(road, station, -laneWidth),
  };
  const [resuming] = stepTraffic([waiting], 0.1, passed, road);
  assert.ok(resuming.speed > 0);
  const [returned] = stepTraffic([resuming], 2, null, road);
  assert.equal(returned.lane, 0);
});

test('a stalled ambulance gets room to restart after five seconds', () => {
  let state = startMission(4);
  const station = 2400;
  state.ego = { ...worldPose(state.road, station), station, lateral: 0, speed: 0 };
  setEmergencyMode(state.ego, state.road, true);
  state.traffic = [
    { x: station + 7, lane: 0, speed: 0, pace: 0.6 },
    { x: station + 11, lane: -2, speed: 0, oncoming: true, pace: 0.8 },
  ];
  for (let i = 0; i < 50; i++) state = stepMission(state);
  assert.ok(Math.abs(state.ego.station - station) < 1e-6);
  assert.ok(state.traffic.slice(0, 2).every((car) => car.speed === 0));
  state = stepMission(state);
  assert.ok(state.traffic.slice(0, 2).every((car) => car.speed > 0 && car.speed <= 1.5));
  for (let i = 0; i < 35; i++) {
    state = stepMission(state);
    assert.equal(state.collision, false);
    if (i === 14) {
      assert.ok(state.traffic[0].speed > 0);
      assert.equal(state.traffic[1].speed, 0);
    }
  }
  assert.ok(state.ego.station > station);
  assert.ok(state.traffic.slice(0, 2).every((car) => car.speed === 0));
});

test('a yielding car on the Stockholm exit keeps moving through the ambulance restart', () => {
  const road = stockholmRoute;
  const station = 1878;
  const ego = {
    ...worldPose(road, station),
    station,
    lateral: 0,
    speed: 0,
    emergencyMode: true,
    stoppedTicks: 50,
  };
  const waiting = { x: 1887, lane: 0, speed: 0, targetSpeed: 0, pace: 0.6 };
  const [pulledOver] = stepTraffic([waiting], 1.6, ego, road);
  assert.ok(pulledOver.yielding && !pulledOver.laneChange);
  let state = { road, ego, traffic: [{ ...pulledOver, targetSpeed: 8.4 }] };
  for (let i = 0; i < 70; i++) {
    state = stepHighway(state);
    assert.equal(state.collision, false);
    if (i === 4) {
      assert.ok(state.ego.speed > 0.25);
      assert.ok(state.traffic[0].speed > 0.6);
      assert.ok(state.plan.predictions[0][10][0] > state.traffic[0].x + 1);
    }
  }
  assert.ok(state.ego.station > waiting.x + carLength);
});

test('the ambulance can restart between yielding cars on Slakthusgatan', () => {
  const road = stockholmRoute;
  const station = 2357.18;
  const lateral = -2.5345;
  const ego = {
    ...worldPose(road, station, lateral, 0.1577),
    station,
    lateral,
    speed: 0,
    emergencyMode: true,
    stoppedTicks: 50,
  };
  const traffic = [
    { x: 2353.16, speed: 0.27, pace: 0.85, targetSpeed: 9.5, lane: 0 },
    { x: 2359.9, speed: 0, pace: 0.85, targetSpeed: 9.35, lane: 0.4, yielding: true },
    {
      x: 2367.93,
      speed: 0,
      pace: 0.85,
      targetSpeed: 9.35,
      lane: -2.4,
      oncoming: true,
      yielding: true,
    },
  ];
  let state = { ego, traffic, road };
  for (let i = 0; i < 55; i++) {
    state = stepHighway(state);
    assert.ok(state.plan.best.safetyFeasible);
    assert.equal(state.collision, false);
  }
  assert.ok(state.ego.station > traffic[2].x + carLength);
});

test('the ambulance can pass on opposing pavement but still rejects curbs and traffic', () => {
  const road = stockholmRoute;
  const x = 2400;
  const ego = { x, y: 0, speed: road.limitAt(x), heading: 0 };
  const traffic = [{ x: x + 23, lane: 0, speed: 3 }];
  const normal = planHighway(ego, traffic, road);
  const ambulance = planHighway({ ...ego, emergencyMode: true }, traffic, road);
  assert.ok(normal.paths.every((path) => path.lane === 0));
  assert.ok(ambulance.best.safetyFeasible);
  assert.ok(ambulance.best.points.at(-1)[1] < -laneWidth / 2);
  assert.ok(ambulance.best.costTerms.progress > normal.best.costTerms.progress);
  assert.ok(ambulance.paths.some((path) => path.trafficInfeasible));
  assert.ok(ambulance.paths.some((path) => path.roadInfeasible));
});

test('the ambulance needs room to steer back before the Slakthusområdet split', () => {
  const road = stockholmRoute;
  const lateral = -2.38;
  const speed = 5.7;
  function passingPaths(x) {
    const ego = { x, y: lateral, heading: 0, speed, emergencyMode: true };
    const { paths } = planHighway(ego, [], road);
    return paths.filter(
      (path) => path.terminal.lateral === lateral && Math.abs(path.terminal.speed - speed) < 0.01,
    );
  }
  const early = passingPaths(1876);
  assert.ok(early.length > 1 && early.every((path) => path.safetyFeasible));

  const late = passingPaths(1883);
  assert.equal(late.length, early.length);
  for (const path of late) {
    // The entire rollout fits, including its endpoint. The remaining
    // pavement runs out before a forward turn can reach the route.
    assert.ok(
      path.worldPoints.every(([x, y], i) =>
        road.onWorldPavement(
          x,
          y,
          worldPose(road, 1883).heading + path.rollout.headings[i],
          path.points[i][0],
        ),
      ),
    );
    assert.ok(path.roadInfeasible && !path.trafficInfeasible && !path.safetyFeasible);
  }
});

test('only the ambulance gets the higher limit and it can merge back when switched off', () => {
  const road = stockholmRoute;
  const station = 2400;
  const lateral = -laneWidth;
  const ego = { ...worldPose(road, station, lateral), station, lateral, speed: 14 };
  setEmergencyMode(ego, road, true);
  let state = stepHighway({ ego, road, traffic: [] });
  assert.equal(road.limitAt(station), 11);
  assert.equal(state.plan.best.terminal.speed, 16.5);
  assert.equal(state.plan.best.costTerms.speedLimitPenalty, 0);
  assert.equal(state.collision, false);
  assert.ok(state.ego.emergencyMode);
  setEmergencyMode(state.ego, road, false);
  state = stepHighway(state);
  assert.ok(state.plan.best.costTerms.speedLimitPenalty > 0);
  assert.equal(state.collision, false);
  assert.ok(Math.abs(state.plan.best.points.at(-1)[1]) < laneWidth / 2);
});

test('the planner reaches every lane from the middle of a clear carriageway', () => {
  const road = stockholmRoute;
  for (const [x, count] of [
    [100, 3],
    [2100, 2],
    [5000, 2],
  ]) {
    const ego = { x, y: (-(count - 1) * laneWidth) / 2, heading: 0, speed: road.limitAt(x) };
    const { paths } = planHighway(ego, [], road);
    for (let lane = 0; lane < count; lane++) {
      assert.ok(
        paths.some(
          ({ points, safetyFeasible }) =>
            safetyFeasible && Math.abs(points.at(-1)[1] + lane * laneWidth) < 0.5,
        ),
        `Missed lane ${lane} at ${x} m`,
      );
    }
    assert.ok(paths.every(({ lane }) => lane === null || lane >= -2 * (count - 1)));
  }
  const { paths } = planHighway({ x: 4460, y: -laneWidth, heading: 0, speed: 17 }, [], road);
  assert.deepEqual([...new Set(paths.map(({ lane }) => lane))], [0, -2, -4, -6]);
});
