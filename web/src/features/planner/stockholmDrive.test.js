import test from 'node:test';
import assert from 'node:assert/strict';
import { stockholmRoute, startMission, stepMission } from './mission.js';
import { carLimit, pedestrianLimit } from './destinationActors.js';
import { crosswalkAt } from './cityMap.js';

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
