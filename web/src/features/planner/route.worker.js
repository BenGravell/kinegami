// Routing runs independently of the 10 Hz planner so an expensive search
// never consumes the buffered playback frames.
import { routeTrip, snapRoad } from './city.js';
import { customRoute, packSamples } from './mission.js';

self.onmessage = ({ data: { id, departure, destination, join, start } }) => {
  const from = snapRoad(departure, 12);
  const to = snapRoad(destination, 1);
  const trip = routeTrip(from, to, departure.heading);
  if (!trip) {
    self.postMessage({ id });
    return;
  }
  const { samples, legs } = customRoute(trip);
  const values = packSamples(samples);
  self.postMessage(
    {
      id,
      update: { join, start, values, legs, size: trip.size, viewBox: trip.viewBox },
    },
    [values.buffer],
  );
};
