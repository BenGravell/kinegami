import { ArrowRight, CarFront, Fence, Gauge } from 'lucide-react';

export const plannerCostTerms = [
  {
    term: 'progress',
    label: 'Progress',
    limit: 100,
    Icon: ArrowRight,
    description: 'Forward progress rewards distance along the selected route.',
  },
  {
    term: 'roadPenalty',
    label: 'Road Safety',
    limit: 50000,
    Icon: Fence,
    description:
      'Road boundary penalty grows quadratically when a path approaches or crosses the edge.',
  },
  {
    term: 'trafficPenalty',
    label: 'Traffic Safety',
    limit: 50000,
    Icon: CarFront,
    description:
      'Traffic penalty grows quadratically as predicted separation from another car shrinks.',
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
