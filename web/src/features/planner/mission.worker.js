import { redirectMission, startMission, stepMission } from './mission.js';
import { missionFrame } from './missionFrame.js';

let state, nextId;
self.onmessage = ({ data }) => {
  if (data?.update) {
    state = redirectMission(state, data.update);
    return;
  }
  if (data) {
    state = startMission(data.leg, data.mission, data.trip, data.seed);
    nextId = 0;
  }
  for (const car of state.traffic) car.id ??= nextId++;
  const start = performance.now();
  state = stepMission(state);
  const stepMs = performance.now() - start;
  for (const car of state.traffic) car.id ??= nextId++;
  const frame = missionFrame(state);
  self.postMessage({ ...frame, stepMs }, frame.plan ? [frame.plan.coordinates.buffer] : []);
};
