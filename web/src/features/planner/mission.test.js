import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stockholmRoute, worldPose, startMission, stepMission, streetWidth } from './mission.js';
import { crossingTraffic, laneWidth, planHighway } from './roadPlanner.js';
import stockholmMap from './stockholm.json' with { type: 'json' };
import { carLength, carWidth, rearOverhang } from '../../visualization/carSprite.js';
const bank = JSON.parse(
  readFileSync(new URL('../../../../data/models/continuous-speed-bank.json', import.meta.url)),
);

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
    state = stepMission(bank, state);
    assert.equal(state.collision, false);
  }
  assert.ok(state.distance >= exit);
  let final = startMission(legs.length - 1, 'stockholm');
  final.ego.station = stockholmRoute.length - 15;
  Object.assign(final.ego, worldPose(final.road, final.ego.station));
  final.traffic = [];
  for (let i = 0; i < 50 && !final.complete; i++) final = stepMission(bank, final);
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
  const workspace = [];
  for (let i = 0; i < 15; i++) {
    const before = state.ego;
    state = stepMission(bank, state, workspace);
    const after = state.ego;
    const dt = 1 / bank.sample_rate_hz;
    const distance = ((before.speed + after.speed) * dt) / 2;
    const heading = (before.heading + after.heading) / 2;
    assert.ok(Math.abs(after.x - before.x - distance * Math.cos(heading)) < 1e-9);
    assert.ok(Math.abs(after.y - before.y - distance * Math.sin(heading)) < 1e-9);
    assert.ok(after.station > before.station);
    assert.deepEqual([after.x, after.y], state.plan.best.worldPoints[1]);
  }
  assert.ok(state.ego.station > 4890);
});

test('traffic and time advance after arrival while the car stays at the destination', () => {
  const arrived = startMission(stockholmRoute.legs.length);
  const next = stepMission(bank, arrived);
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
  assert.deepEqual(stepMission(bank, state).traffic, []);

  const through = startMission();
  through.traffic = [{ ...through.traffic[0], x: road.throughLength - 0.1 }];
  const next = stepMission(bank, through);
  assert.deepEqual(next.traffic, []);
  assert.deepEqual(next.plan.predictions, []);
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
    state = stepMission(bank, state);
    if (state.ego.station < junction - 15) continue;
    assertOnPavement(state, streets);
    assert.equal(state.collision, false);
  }
  assert.ok(state.ego.station >= junction + 15);
});

test('Stockholm neighborhood traffic forms queues, yields to crossing cars and forces ego to wait', () => {
  let state = startMission(2, 'stockholm');
  assert.equal(state.traffic.length, 2);
  assert.equal(startMission(4, 'stockholm').traffic.length, 2);
  const end = stockholmRoute.legs[9].s;
  let stoppedFrames = 0;
  let crossStoppedFrames = 0;
  let crossSlowFrames = 0;
  let nearLimitFrames = 0;
  let peakTraffic = 0;
  let peakCrossing = 0;
  for (let i = 0; i < 6000 && state.ego.station < end; i++) {
    state = stepMission(bank, state);
    const crossing = crossingTraffic(state.road);
    peakTraffic = Math.max(peakTraffic, state.traffic.length);
    peakCrossing = Math.max(peakCrossing, crossing.length);
    if (state.ego.speed < 0.25) stoppedFrames++;
    if (state.ego.speed < 2) {
      const { station: x } = state.ego;
      const crossingOccupied = crossing.some(
        (car) => Math.abs(car.y) < 4 && car.x > x && car.x - x < 15,
      );
      const closeLead = state.traffic.some((car) => !car.through && car.x > x && car.x - x < 20);
      if (crossingOccupied && !closeLead) {
        crossSlowFrames++;
        if (state.ego.speed < 0.25) crossStoppedFrames++;
      }
    }
    if (
      state.traffic.some((car) => {
        const limit = state.road.limitAt(car.x);
        return (
          car.neighborhood &&
          car.targetSpeed >= 0.95 * limit &&
          car.speed >= 0.9 * limit &&
          car.speed <= 1.1 * limit
        );
      })
    )
      nearLimitFrames++;
    assert.equal(state.plan.predictions.length, state.traffic.length + crossing.length);
    assert.equal(state.collision, false);
  }
  assert.ok(peakTraffic >= 2 && peakTraffic <= 6);
  assert.equal(peakCrossing, 4);
  assert.ok(crossStoppedFrames > 0, 'ego stops for cross traffic itself');
  assert.ok(crossSlowFrames >= 0.5 * bank.sample_rate_hz, 'ego yields while cross traffic passes');
  assert.ok(nearLimitFrames >= 5 * bank.sample_rate_hz, 'traffic reaches the local speed limit');
  assert.ok(stoppedFrames <= 40 * bank.sample_rate_hz);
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
      state = stepMission(bank, state);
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
  for (let i = 0; i < 470 && state.distance < state.road.exit; i++) {
    state = stepMission(bank, state);
    if (i === 0)
      assert.deepEqual(
        state.plan.baselines.map((b) => b.lane),
        [0, -2, -4],
      );
    assert.equal(state.collision, false, 'contact at step ' + i);
    if (state.ego.station < lead.x + lead.speed * state.time && state.ego.lateral < -2.5)
      movedLeft = true;
  }
  assert.ok(movedLeft);
  assert.ok(state.passes >= 2);
  assert.ok(state.distance >= state.road.exit);
  assert.ok(Math.abs(state.ego.lateral) < 0.45);
  assert.equal(state.plan.baselines.length, 1);
});

test('all planners reach every lane from the middle of a clear carriageway', () => {
  const road = stockholmRoute;
  for (const [x, count] of [
    [100, 3],
    [2100, 2],
    [5000, 2],
  ]) {
    const ego = { x, y: (-(count - 1) * laneWidth) / 2, heading: 0, speed: road.limitAt(x) };
    for (const planner of ['legendre', 'cubic', 'quintic']) {
      const { paths } = planHighway(bank, ego, [], road, undefined, planner);
      for (let lane = 0; lane < count; lane++) {
        assert.ok(
          paths.some(
            ({ points, safetyFeasible }) =>
              safetyFeasible && Math.abs(points.at(-1)[1] + lane * laneWidth) < 0.5,
          ),
          `${planner} missed lane ${lane} at ${x} m`,
        );
      }
      assert.ok(paths.every(({ lane }) => lane === null || lane >= -2 * (count - 1)));
    }
  }
  const { baselines } = planHighway(
    bank,
    { x: 4460, y: -laneWidth, heading: 0, speed: 17 },
    [],
    road,
  );
  assert.deepEqual(
    baselines.map(({ lane }) => lane),
    [0, -2, -4, -6],
  );
});
