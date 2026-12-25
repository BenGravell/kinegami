import { startMission, stepMission } from './mission.js';
import { missionFrame } from './missionFrame.js';

let bank, state, nextId;
self.onmessage = ({ data }) => {
  if (data?.bank) {
    bank = data.bank;
    state = startMission(data.leg, data.mission);
    nextId = 0;
  }
  for (const car of state.traffic) car.id ??= nextId++;
  const start = performance.now();
  state = stepMission(bank, state);
  const stepMs = performance.now() - start;
  for (const car of state.traffic) car.id ??= nextId++;
  const frame = missionFrame(state);
  self.postMessage({ ...frame, stepMs }, [frame.plan.coordinates.buffer]);
};
