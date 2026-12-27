import { redirectMission, startMission, stepMission } from './mission.js';
import { missionFrame } from './missionFrame.js';

let bank, state, nextId, planner;
// No rollout references escape missionFrame. Reuse this worker's fixed-bank
// buffers only after the previous frame has been posted.
const workspace = [];
self.onmessage = ({ data }) => {
  if (data?.planner) {
    planner = data.planner;
    if (!data.bank) return;
  }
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
  state = stepMission(bank, state, workspace, planner);
  const stepMs = performance.now() - start;
  for (const car of state.traffic) car.id ??= nextId++;
  const frame = missionFrame(state);
  self.postMessage(
    { ...frame, stepMs, planner },
    frame.plan ? [frame.plan.coordinates.buffer] : [],
  );
};
