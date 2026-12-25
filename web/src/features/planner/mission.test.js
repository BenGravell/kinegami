import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  route,
  austinRoute,
  bostonRoute,
  richardsonRoute,
  sodertaljeRoute,
  stockholmRoute,
  worldPose,
  startMission,
  stepMission,
  streetWidth,
  visibleStreets,
  crossingStreets,
  throughStreets,
} from './mission.js';
import { crossingTraffic, laneWidth, trafficPose, predictTraffic } from './roadPlanner.js';
import stockholmMap from './stockholm.json' with { type: 'json' };
import { carLength, carWidth, rearOverhang } from '../../visualization/carSprite.js';
const bank = JSON.parse(
  readFileSync(new URL('../../../../data/models/continuous-speed-bank.json', import.meta.url)),
);

test('street culling preserves border overlap, crossing segments and map order', () => {
  for (const road of [
    route,
    stockholmRoute,
    richardsonRoute,
    bostonRoute,
    austinRoute,
    sodertaljeRoute,
  ]) {
    for (const { s } of road.legs) {
      const car = worldPose(road, s);
      const visible = visibleStreets(road, car, 100);
      assert.ok(visible.length > 0 && visible.length < road.streets.length);
      assert.deepEqual(
        visible,
        road.streets.filter((street) => visible.includes(street)),
      );
      for (const street of road.streets) {
        const margin = 100 + (streetWidth(street) + 0.55) / 2;
        if (street.points.some(([x, y]) => Math.hypot(x - car.x, y - car.y) <= margin))
          assert.ok(visible.includes(street));
      }
    }
    const street = road.streets[0];
    const [x, y] = street.points[0];
    assert.ok(
      visibleStreets(road, { x: x + streetWidth(street) / 2 + 0.25, y }, 0).includes(street),
    );
  }
});

test('Södertälje follows E20 from Moraberg to the entrance at Industrivägen 21', () => {
  const road = sodertaljeRoute;
  assert.deepEqual(
    road.legs.map(({ name }) => name),
    [
      'E4/E20 south · Moraberg',
      'E20 · Saltskog Östra',
      'Exit to Scania',
      'Verkstadsvägen',
      'Hertig Carls väg',
      'Uthamnsvägen',
      'Industrivägen',
      'Industrivägen 21',
    ],
  );
  const start = worldPose(road, 0);
  const finish = worldPose(road, road.length);
  assert.ok(Math.hypot(start.x - 1112.4, start.y + 560.1) < 3);
  assert.ok(Math.sin(start.heading) > 0.9);
  assert.ok(Math.hypot(finish.x - 987.9, finish.y - 1650.6) < 3);
  assert.ok(road.freewayAt(0) && !road.freewayAt(road.length));
  const initial = startMission(0, 'sodertalje');
  assert.deepEqual([...new Set(initial.traffic.map(({ lane }) => lane))], [0, -2]);
  const through = road.throughPose(road.exit + 150, -2).world;
  assert.ok(
    distanceToStreet(
      through,
      road.streets.filter(({ name }) => name === 'E 4'),
    ) < laneWidth,
  );
  for (let s = 0; s <= road.length; s++) {
    assert.ok(road.onPavement(s, 0, 0), `Off pavement at ${s} m`);
  }
  const last = startMission(road.legs.length - 1, 'sodertalje');
  assert.ok(last.traffic.every((car) => !car.freeway));
  assert.ok(startMission(road.legs.length, 'sodertalje').complete);
});

test('Austin connects Jenner Cove to the Research Boulevard driveway on surface streets', () => {
  const road = austinRoute;
  assert.deepEqual(
    road.legs.map(({ name }) => name),
    [
      '7802 Jenner Cove',
      'Quadros Pass',
      'Taranto Drive',
      'Tamayo Drive',
      'Dallas Drive',
      'Blackfoot Trail',
      'McNeil Drive',
      'Oak Knoll Drive',
      'Research Boulevard south',
      '11570 Research Boulevard',
    ],
  );
  const start = worldPose(road, 0);
  const finish = worldPose(road, road.length);
  assert.ok(Math.hypot(start.x + 766.4, start.y + 1904.5) < 3);
  assert.ok(Math.hypot(finish.x - 313.1, finish.y - 2309.8) < 3);
  assert.equal(road.edges.at(-1).street.kind, 'service');
  for (let s = 0; s <= road.length; s++) {
    assert.ok(!road.freewayAt(s));
    assert.ok(road.onPavement(s, 0, 0), `Off pavement at ${s} m`);
  }
  const driveway = startMission(road.legs.length - 1, 'austin');
  assert.ok(driveway.traffic.every(({ x }) => x < road.samples.length));
  assert.ok(startMission(road.legs.length, 'austin').complete);
});

test('Boston runs from Medford Street to Fenway Park via the entrance loop and Storrow Drive', () => {
  const road = bostonRoute;
  assert.deepEqual(
    road.legs.map(({ name }) => name),
    [
      '275 Medford Street',
      'Main Street',
      'Mishawum Street',
      'Rutherford Avenue',
      'Entrance loop',
      'US 1',
      'MA-28 S / MA-3 N',
      'Leverett Connector',
      'Storrow Drive',
      'Exit to Kenmore Square',
      'Beacon Street',
      'Commonwealth Avenue',
      'Fenway Park · Brookline Avenue',
    ],
  );
  const start = worldPose(road, 0);
  const finish = worldPose(road, road.length);
  assert.ok(Math.hypot(start.x - 1506, start.y + 1758.6) < 3);
  assert.ok(Math.cos(start.heading) < 0 && Math.sin(start.heading) < 0);
  assert.ok(Math.hypot(finish.x + 1561.8, finish.y - 2021.6) < 3);
  assert.ok(road.freewayAt(road.exit - 200));
  assert.ok(!road.freewayAt(0) && !road.freewayAt(road.length));
  const through = road.throughPose(road.exit + 200, -2).world;
  const storrow = road.streets.filter(({ name }) => name === 'Storrow Drive');
  assert.ok(distanceToStreet(through, storrow) < laneWidth);
  assert.ok(through.x < worldPose(road, road.exit + 200).x);
  for (let s = 0; s <= road.length; s++) {
    assert.ok(road.onPavement(s, 0, 0), `Off pavement at ${s} m`);
  }
  for (const [leg, { s }] of road.legs.entries()) {
    assert.equal(startMission(leg, 'boston').ego.x, s);
  }
});

test('Richardson connects US 75 to the eastbound turnpike through UT Dallas', () => {
  const road = richardsonRoute;
  assert.deepEqual(
    road.legs.map(({ name }) => name),
    [
      'US 75 north · Arapaho Road',
      'Exit to Campbell Road',
      'US 75 frontage road',
      'Campbell Road west',
      'University Parkway',
      'Roundabout',
      'Loop Road SW',
      'Drive H',
      'Franklyn Jenifer Drive',
      'Waterview Parkway',
      'President George Bush Highway',
      'Turnpike on-ramp',
      'President George Bush Turnpike east',
    ],
  );
  const start = worldPose(road, 0);
  const finish = worldPose(road, road.length);
  assert.ok(Math.sin(start.heading) < 0 && Math.cos(finish.heading) > 0.99);
  assert.ok(road.legs[6].s - road.legs[5].s > 100);
  for (let s = 0; s <= road.length; s++) {
    assert.ok(road.onPavement(s, 0, 0), `Off pavement at ${s} m`);
  }
  for (const [leg, { s }] of road.legs.entries()) {
    assert.equal(startMission(leg, 'richardson').ego.x, s);
  }
});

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
  assert.equal(startMission(legs.length - 1, 'stockholm').ego.x, merge);
  assert.equal(startMission(legs.length, 'stockholm').complete, true);
  let state = startMission(0, 'stockholm');
  assert.equal(state.road, stockholmRoute);
  for (let i = 0; i < 750 && state.distance < exit; i++) {
    state = stepMission(bank, state);
    assert.equal(state.collision, false);
  }
  assert.ok(state.distance >= exit);
  let final = startMission(legs.length - 1, 'stockholm');
  final.ego.x = stockholmRoute.length - 15;
  final.traffic = [];
  for (let i = 0; i < 50 && !final.complete; i++) final = stepMission(bank, final);
  assert.ok(final.complete);
  assert.ok(final.distance < stockholmRoute.length + 3);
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

function assertOnPavement({ road, ego }, streets) {
  const { x, y, heading } = worldPose(road, ego.x, ego.y, ego.heading);
  for (const longitudinal of [-rearOverhang, carLength - rearOverhang]) {
    for (const lateral of [-carWidth / 2, carWidth / 2]) {
      const corner = {
        x: x + longitudinal * Math.cos(heading) - lateral * Math.sin(heading),
        y: y + longitudinal * Math.sin(heading) + lateral * Math.cos(heading),
      };
      assert.ok(
        streets.some((street) => distanceToStreet(corner, [street]) <= streetWidth(street) / 2),
        `${road.mission}: vehicle clips the curb at ${ego.x} m`,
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
  for (let i = 0; i < 400 && state.ego.x < junction + 15; i++) {
    state = stepMission(bank, state);
    if (state.ego.x < junction - 15) continue;
    assertOnPavement(state, streets);
    assert.equal(state.collision, false);
  }
  assert.ok(state.ego.x >= junction + 15);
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
  for (let i = 0; i < 6000 && state.ego.x < end; i++) {
    state = stepMission(bank, state);
    const crossing = crossingTraffic(state.road);
    peakTraffic = Math.max(peakTraffic, state.traffic.length);
    peakCrossing = Math.max(peakCrossing, crossing.length);
    if (state.ego.speed < 0.25) stoppedFrames++;
    if (state.ego.speed < 2) {
      const { x } = state.ego;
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
  assert.ok(state.ego.x >= end, 'ego resumes through the neighborhood');
});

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

test('both exit routes stay in the right lane until the ramp diverges', () => {
  for (const road of [route, stockholmRoute]) {
    let previous = 0;
    for (let d = -70; d <= 100; d++) {
      const s = road.exit + d;
      const ego = worldPose(road, s);
      const rightLane = road.throughPose(s, 0).world;
      const lateral =
        (ego.y - rightLane.y) * Math.cos(rightLane.heading) -
        (ego.x - rightLane.x) * Math.sin(rightLane.heading);
      assert.ok(lateral >= -0.1, `${road.mission}: moved left at ${d} m`);
      assert.ok(lateral >= previous - 0.1, `${road.mission}: moved back toward the highway`);
      if (d <= -15) assert.ok(Math.abs(lateral) < 0.1);
      previous = lateral;
    }
    assert.ok(previous > laneWidth);
    assert.equal(road.samples[Math.ceil(road.exit + 100)].offset, 0);
  }
});

test('all four corners stay on the freeway or ramp through both exits', () => {
  for (const road of [route, stockholmRoute]) {
    const streets = road.streets.filter(
      ({ kind }) => kind === 'motorway' || kind === 'motorway_link',
    );
    let state = startMission(0, road.mission);
    state.ego.x = road.exit - 40;
    state.ego.speed = road.limitAt(state.ego.x);
    state.traffic = [];
    for (let i = 0; i < 150 && state.ego.x < road.exit + 80; i++) {
      state = stepMission(bank, state);
      assertOnPavement(state, streets);
      assert.equal(state.collision, false);
    }
    assert.ok(state.ego.x >= road.exit + 80);
  }
});

test('a corner over the ramp edge makes a centred car infeasible', () => {
  const state = startMission();
  state.ego = { x: route.exit + 10, y: 0, heading: 0.35, speed: 0 };
  state.traffic = [];
  const next = stepMission(bank, state);
  assert.ok(next.plan.paths.every((path) => path.roadInfeasible));
  assert.ok(next.collisions.some(({ type }) => type === 'road boundary'));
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
