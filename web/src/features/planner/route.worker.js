// Routing runs independently of the 10 Hz planner so an expensive search
// never consumes the buffered playback frames.
import { canFinishOnApproach, roundedTrip, snapRoad } from './city.js';
import { packSamples } from './mission.js';

self.onmessage = ({ data: { id, departure, destination, join, start, finish, teleport } }) => {
  if (teleport) {
    const trip = roundedTrip(teleport, snapRoad(destination, 12));
    self.postMessage({ id, trip: trip?.trip });
    return;
  }
  if (finish) {
    self.postMessage({ id, update: canFinishOnApproach(departure) ? finish : undefined });
    return;
  }
  const from = snapRoad(departure, 12);
  const road = roundedTrip(from, destination, departure.heading);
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
