import { redirectMission, startMission, stepMission } from './mission.js';
import { missionFrame } from './missionFrame.js';

let bank, state, nextId;
// No rollout references escape missionFrame. Reuse this worker's fixed-bank
// buffers only after the previous frame has been posted.
const workspace = [];
self.onmessage = ({ data }) => {
  if (data?.update) {
    state = redirectMission(state, data.update);
    return;
  }
  if (data?.bank) {
    bank = data.bank;
    state = startMission(data.leg, data.mission, data.trip);
    nextId = 0;
  }
  for (const car of state.traffic) car.id ??= nextId++;
  const start = performance.now();
  state = stepMission(bank, state, workspace);
  const stepMs = performance.now() - start;
  for (const car of state.traffic) car.id ??= nextId++;
  const frame = missionFrame(state);
  self.postMessage({ ...frame, stepMs }, frame.plan ? [frame.plan.coordinates.buffer] : []);
};
