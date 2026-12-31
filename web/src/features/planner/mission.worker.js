import { redirectMission, startMission, stepMission } from './mission.js';
import { missionFrame } from './missionFrame.js';
import { setEmergencyMode } from './roadPlanner.js';

let state, nextId;
self.onmessage = ({ data }) => {
  if (data?.update) {
    state = redirectMission(state, data.update);
    return;
  }
  if (data?.mission) {
    state = startMission(data.leg, data.mission, data.trip, data.seed);
    nextId = 0;
  }
  if (data) {
    setEmergencyMode(state.ego, state.road, data.emergencyMode);
    if (!data.mission) return;
  }
  for (const car of state.traffic) car.id ??= nextId++;
  const start = performance.now();
  state = stepMission(state);
  for (const car of state.traffic) car.id ??= nextId++;
  // The frame requests the remaining candidate scores and rollouts.
  const frame = missionFrame(state);
  const stepMs = performance.now() - start;
  self.postMessage({ ...frame, stepMs }, frame.plan ? [frame.plan.coordinates.buffer] : []);
};
