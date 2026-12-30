import { ArrowUp, CarFront, Fence, Gauge } from 'lucide-react';

export const plannerCostTerms = [
  {
    term: 'progress',
    label: 'Progress',
    limit: 100,
    Icon: ArrowUp,
    description: 'Forward progress rewards distance along the selected route.',
  },
  {
    term: 'roadPenalty',
    label: 'Road Safety',
    limit: 50000,
    Icon: Fence,
    description: 'Driving close to the road edge costs more at higher speeds.',
  },
  {
    term: 'trafficPenalty',
    label: 'Traffic Safety',
    limit: 50000,
    Icon: CarFront,
    description:
      'The planner weighs the closest approach to each car, relative speed and the gap to a lead car.',
  },
  {
    term: 'speedLimitPenalty',
    label: 'Speed Limit',
    limit: 100,
    Icon: Gauge,
    description:
      'The speed penalty increases above the local target, which falls before tight turns.',
  },
];
