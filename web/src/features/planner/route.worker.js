// Routing runs independently of the 10 Hz planner so an expensive search
// never consumes the buffered playback frames.
import { roundedTrip, snapRoad } from './city.js';
import { packSamples } from './mission.js';

self.onmessage = ({ data: { id, departure, destination, join, start } }) => {
  const from = snapRoad(departure, 12);
  const to = snapRoad(destination, 1);
  const road = roundedTrip(from, to, departure.heading);
  if (!road) {
    self.postMessage({ id });
    return;
  }
  const { samples, legs, cutouts } = road;
  const values = packSamples(samples);
  self.postMessage(
    {
      id,
      update: {
        join,
        start,
        values,
        legs,
        cutouts,
        size: road.trip.size,
        viewBox: road.trip.viewBox,
      },
    },
    [values.buffer],
  );
};
