import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  route,
  stockholmRoute,
  worldPose,
  startMission,
  stepMission,
  crossingStreets,
  throughStreets,
} from './mission.js';
import { trafficPose, predictTraffic } from './roadPlanner.js';
const bank = JSON.parse(
  readFileSync(new URL('../../../../data/models/continuous-speed-bank.json', import.meta.url)),
);

test('Stockholm mission follows the requested streets and reaches the E20 exit', () => {
  const { legs, edges, exit, merge } = stockholmRoute;
  assert.deepEqual(
    legs.map(({ name }) => name),
    [
      'E20 east · Västberga',
      'Exit to Södertäljevägen',
      'Södertäljevägen',
      'Årstabergsvägen',
      'Sjöviksbacken',
      'Årstaskogs Väg',
      'Årsta Skolgränd',
      'Årstaskogs Väg',
      'Årsta Skolgränd',
      'Årstaskogs Väg',
      'Sjöviksbacken',
      'Årstabergsvägen',
      'Åby Trafikplats',
      'On-ramp to Route 75',
      'Route 75 east · Globen',
    ],
  );
  assert.ok(edges.every((edge, i) => i === 0 || edge.from === edges[i - 1].to));
  assert.equal(edges[0].street.kind, 'motorway');
  assert.equal(edges.at(-1).street.kind, 'motorway');
  assert.equal(startMission(legs.length - 1, 'stockholm').ego.x, merge);
  assert.equal(startMission(legs.length, 'stockholm').complete, true);
  let state = startMission(0, 'stockholm');
  assert.equal(state.road, stockholmRoute);
  for (let i = 0; i < 160 && state.distance < exit; i++) {
    state = stepMission(bank, state);
    assert.equal(state.collision, false);
  }
  assert.ok(state.distance >= exit);
});
test('the two-block Davis route leaves and rejoins I-80 via directed ramps', () => {
  const { edges, legs, samples } = route;
  assert.equal(edges[0].street.kind, 'motorway');
  assert.equal(edges.at(-1).street.kind, 'motorway');
  assert.deepEqual(
    legs.slice(3, -3).map((leg) => leg.name),
    ['E Street', '3rd Street', 'D Street', '1st Street'],
  );
  assert.ok(route.secondStreet - legs[3].s > 130);
  assert.ok(legs[4].s - route.secondStreet > 130);
  assert.ok(edges.some((edge) => edge.street.kind === 'residential'));
  assert.equal(
    legs.filter((leg) => leg.name.includes('I-80') || leg.name.startsWith('Exit')).length,
    4,
  );
  for (const [i, { from, to, street }] of edges.entries()) {
    if (i) assert.equal(edges[i - 1].to, from);
    assert.notEqual(from, to);
    assert.ok(street.points.length >= 2);
  }
  for (let s = 1; s < samples.length; s++) {
    const a = worldPose(route, s - 1),
      b = worldPose(route, s);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 2);
    assert.ok(samples[s].limit > 0 && samples[s].limit <= 20);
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

test('cross traffic stays on Olive Drive in both directions', () => {
  for (const crossing of route.crossings) {
    const state = startMission(2);
    state.ego.x = crossing - 170;
    state.traffic = [];
    const next = stepMission(bank, state);
    for (let i = 0; i <= 210; i++) {
      const car = next.road.crossCar.at(i / 10);
      const pose = car.world;
      const distance = distanceToStreet(pose, crossingStreets);
      assert.ok(distance < 2.4, 'distance from Olive Drive ' + distance);
      if (i < bank.frames) {
        const [x, y] = next.plan.predictions[0][i];
        assert.ok(Math.hypot(x - car.x, y - car.y) < 1e-6);
      }
    }
  }
});

test('ego brakes for 2nd Street traffic and resumes after it clears E Street', () => {
  let state = startMission(3);
  const crossing = route.secondStreet;
  const second = crossingStreets.filter((street) => street.name === '2nd Street');
  let approached = false;
  let yielded = false;
  for (let i = 0; i < 300 && state.ego.x < crossing + 10; i++) {
    state = stepMission(bank, state);
    const { ego, road } = state;
    assert.equal(state.collision, false);
    if (ego.x < crossing - 40 && ego.speed > 7) approached = true;
    const car = road.crossCar;
    if (car && Math.abs(car.y) < 1) {
      assert.ok(distanceToStreet(car.world, second) < 2.4);
      assert.ok(ego.x < crossing - 5);
      assert.ok(ego.speed < 3);
      yielded = true;
    }
  }
  assert.ok(approached && yielded);
  assert.ok(state.ego.x >= crossing + 10 && state.ego.speed > 7);
});

test('left-lane traffic stays on I-80 as the route shifts onto the ramp', () => {
  const car = { ...startMission().traffic[2], x: route.exit - 54 };
  const prediction = predictTraffic(trafficPose(car, route), 51, 10, route);
  assert.equal(prediction.length, 51);
  for (const [i, [x, y]] of prediction.entries()) {
    const pose = trafficPose({ ...car, x: car.x + (car.speed * i) / 10 }, route);
    assert.deepEqual([x, y], [pose.x, pose.y]);
    assert.ok(distanceToStreet(worldPose(route, x, y), throughStreets) < 4.1);
  }
});

test('traffic persists near ego at the exit, merge and finish', () => {
  const state = startMission();
  state.ego.x = route.exit - 0.1;
  state.townTraffic = true;
  state.traffic = [{ ...state.traffic[2], x: route.exit - 0.2 }];
  const exited = stepMission(bank, state);
  assert.ok(exited.ego.x > route.exit);
  assert.ok(exited.traffic[0].x > route.exit);
  assert.equal(exited.plan.predictions.length, 1);

  const merging = startMission(route.legs.length - 2);
  merging.ego.x = route.merge - 89;
  merging.traffic = [{ ...merging.traffic[0], x: route.merge + 80 }];
  const merged = stepMission(bank, merging);
  assert.equal(merged.traffic[0].cruise, merging.traffic[0].cruise);
  assert.ok(merged.traffic.length > 1);
  const ego = worldPose(route, merged.ego.x, merged.ego.y);
  for (const car of merged.traffic.slice(1)) {
    const point = worldPose(route, car.x, trafficPose(car, route).y);
    assert.ok(Math.hypot(point.x - ego.x, point.y - ego.y) > 120);
  }

  const finishing = startMission(route.legs.length - 1);
  finishing.ego.x = route.length - 25;
  finishing.traffic = [{ ...finishing.traffic[0], x: route.length - 0.1 }];
  const next = stepMission(bank, finishing);
  assert.ok(next.traffic[0].x > route.length);
  assert.equal(next.plan.predictions[0].length, bank.frames);
});

test('cross traffic enters and leaves outside the planning window', () => {
  for (const crossing of route.crossings) {
    const state = startMission(2);
    state.ego.x = crossing - 170;
    state.traffic = [];
    const next = stepMission(bank, state);
    const car = next.road.crossCar;
    const ego = worldPose(route, next.ego.x, next.ego.y);
    assert.ok(Math.hypot(car.world.x - ego.x, car.world.y - ego.y) > 120);
    next.ego.x = crossing;
    next.road.crossCar = car.at(21.1);
    const nearby = stepMission(bank, next);
    assert.ok(nearby.road.crossCar);
    assert.equal(nearby.plan.predictions.length, 1);
    nearby.ego.x = crossing + 120;
    nearby.road.crossCar = car.at(28);
    const distant = stepMission(bank, nearby);
    assert.equal(distant.road.crossCar, null);
    assert.equal(distant.plan.predictions.length, 0);
  }
});

test('cross traffic is predicted and the final leg reaches the mission finish', () => {
  const state = startMission(2);
  state.ego.x = state.road.crossings[0] - 45;
  state.traffic = [];
  const next = stepMission(bank, state);
  assert.ok(next.road.crossCar);
  assert.equal(next.plan.predictions.length, 1);
  next.road.crossCar = next.road.crossCar.at(12);
  assert.ok(stepMission(bank, next).plan.predictions[0].at(-1)[1] > 0);
  let final = startMission(route.legs.length - 1);
  for (let i = 0; i < 650 && !final.complete; i++) final = stepMission(bank, final);
  assert.ok(final.complete);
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
    if (state.ego.x < lead.x + lead.speed * state.time && state.ego.y < -2.5) movedLeft = true;
  }
  assert.ok(movedLeft);
  assert.ok(state.passes >= 2);
  assert.ok(state.distance >= state.road.exit);
  assert.ok(Math.abs(state.ego.y) < 0.45);
  assert.equal(state.plan.baselines.length, 1);
});
