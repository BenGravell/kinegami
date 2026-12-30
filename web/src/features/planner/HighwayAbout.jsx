import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Heading } from '@astryxdesign/core/Heading';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Slider } from '@astryxdesign/core/Slider';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
import { ArrowLeft, CarFront, ChartColumn, Map, Pause, Route, Waypoints } from 'lucide-react';
import { Following, Forecast, openingPlan } from './GuideDiagrams.jsx';
import CostSwarm from './CostSwarm.jsx';
import { plannerCostTerms } from './costTerms.js';
import { missions, stockholmRoute } from './mission.js';
import atlas from './atlas/overview.webp';

const topics = [
  { id: 'drive', label: 'The drive', Icon: Route },
  { id: 'map', label: 'Stockholm', Icon: Map },
  { id: 'planner', label: 'Ego planner', Icon: Waypoints },
  { id: 'cost', label: 'Cost function', Icon: ChartColumn },
  { id: 'traffic', label: 'Traffic', Icon: CarFront },
];

function Drive({ plan }) {
  return (
    <>
      <VStack gap={4} className="guide-copy">
        <Heading level={2}>Five seconds ahead</Heading>
        <Text type="large" as="p">
          A slow car is 38 meters ahead. Brake or slip into the middle lane? Drag the time slider to
          see how the planner handles the opening stretch of Route 75.
        </Text>
        <List edge="flush" hasDividers>
          <ListItem
            startContent={<i className="guide-key planned" />}
            label="Planned trajectory"
            description={<Text>Orange shows our path. Dots mark each second.</Text>}
          />
          <ListItem
            startContent={<i className="guide-key traffic" />}
            label="Traffic predictions"
            description={<Text>Gray bands show where the planner expects traffic to move.</Text>}
          />
          <ListItem
            startContent={<i className="guide-key candidates" />}
            label="Candidate trajectories"
            description={<Text>Thin lines run from low cost in orange to high cost in blue.</Text>}
          />
        </List>
        <Collapsible trigger="Driving and camera controls" defaultIsOpen={false}>
          <VStack gap={3}>
            <Text as="p">
              Turn on Choose destination and tap an unhatched road. Turn it off to clear the
              hatching. Jump to a leg to start fresh traffic there.
            </Text>
            <Text as="p">
              Tap the siren for Emergency mode. The ambulance can use the full paved width,
              including oncoming lanes. Its speed limit rises by 50%. Drivers in both directions
              pull right and stop when there’s room for the ambulance to pass. On narrow streets
              they keep moving. If the ambulance stays stopped, nearby cars can ease forward to make
              room.
            </Text>
            <Text as="p">
              Drag to pan, scroll or pinch to zoom, and twist two fingers or right-drag horizontally
              to rotate. Center on ego puts the car near the bottom, facing up. Ego lock follows it.
              Unlock to hold the view still.
            </Text>
            <Text as="p">
              Show all Stockholm opens the city view. The minimap always points north. Use Scene
              visibility to reveal candidate and infeasible paths.
            </Text>
          </VStack>
        </Collapsible>
      </VStack>
      <Forecast plan={plan} selected={plan.best} showLayers />
    </>
  );
}

function Stockholm() {
  const [leg, setLeg] = useState(0);
  const { legs, samples, length, overview } = stockholmRoute;
  const start = Math.round(legs[leg].s);
  const end = Math.round(legs[leg + 1]?.s ?? length);
  const { x, y } = samples[start];
  return (
    <>
      <VStack gap={4} className="guide-copy">
        <Heading level={2}>Across Stockholm</Heading>
        <Text type="large" as="p">
          Follow Route 75 east toward Globen. At Sofielund, take the exit into Slakthusområdet.
          Rejoin Nynäsvägen north and cross Johanneshovsbron into Södermalm. The drive ends above
          Hammarbyslussen.
        </Text>
        <Text as="p">
          The simulator finds the shortest route through the waypoints, respecting OpenStreetMap
          road directions. It rounds corners, simplifies lane layouts and traffic rules, and sets
          its own speeds for bends and road types.
        </Text>
        <Collapsible trigger="Map details and credits" defaultIsOpen={false}>
          <VStack gap={3}>
            <Text as="p">
              The circular city map spans 11.5 km, extending roughly 1.5 km or more beyond the ring
              road. The proposed eastern link helps define the extent. Tunnels appear as cutaways.
            </Text>
            <Text as="p">
              Road widths come from <a href="https://www.nvdb.se/">Trafikverket NVDB</a> and
              OpenStreetMap where available, with estimates elsewhere. Lane spacing is modeled
              separately. OpenStreetMap supplies building outlines, trees and paths. Roof details,
              shadows and parking stripes are illustrated.
            </Text>
            <Text as="p">
              <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>{' '}
              under the{' '}
              <a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License</a>.
            </Text>
            <Text as="p">
              Ground texture uses a color-adjusted crop of the{' '}
              <a href="https://esa-worldcover.org/en/data-access">
                ESA WorldCover 2021 Sentinel-2 composite
              </a>{' '}
              (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>). © ESA
              WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed
              by ESA WorldCover consortium.
            </Text>
          </VStack>
        </Collapsible>
      </VStack>
      <VStack gap={4} className="guide-demo">
        <svg
          className="guide-map"
          viewBox={missions.stockholm.wideView}
          role="img"
          aria-label={`Stockholm route with ${legs[leg].name} highlighted`}
        >
          <image href={atlas} x="1536" y="-640" width="2304" height="2304" />
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            <polyline points={overview} stroke="var(--color-background-surface)" strokeWidth="32" />
            <polyline points={overview} stroke="var(--color-text-secondary)" strokeWidth="18" />
            <polyline
              points={samples
                .slice(start, end + 1)
                .map(({ x, y }) => x + ',' + y)
                .join(' ')}
              stroke="var(--color-text-accent)"
              strokeWidth="30"
            />
          </g>
          <circle
            cx={x}
            cy={y}
            r="36"
            fill="var(--color-text-accent)"
            stroke="var(--color-background-surface)"
            strokeWidth="10"
          />
        </svg>
        <Slider
          label="Route leg"
          min={0}
          max={legs.length - 1}
          value={leg}
          onChange={setLeg}
          formatValue={(value) => `${value + 1} of ${legs.length}`}
          valueDisplay="text"
        />
        <HStack hAlign="between" vAlign="center" gap={3}>
          <Text type="large">{legs[leg].name}</Text>
          <Text type="code">{end - start} m</Text>
        </HStack>
      </VStack>
    </>
  );
}

function Planner({ plan }) {
  const [choice, setChoice] = useState('pass');
  const selected = plan.alternatives[choice];
  const explanations = {
    pass: 'The middle lane gives the car room to pass. This path earns the highest score among the feasible options.',
    brake:
      'The best path in the right lane slows down behind the lead car. It covers less ground but keeps a safe gap.',
    coast:
      'At 17 m/s the car catches the slower leader before five seconds are up. The planner rules out this path.',
  };
  return (
    <>
      <VStack gap={4} className="guide-copy">
        <Heading level={2}>A tenth of a second</Heading>
        <Text type="large" as="p">
          The ego car tries {plan.paths.length} paths here. {plan.feasible.length} pass both the
          road and traffic checks. It takes the first tenth of a second of the winning path, then
          plans all over again.
        </Text>
        <ToggleButtonGroup
          label="Compare paths"
          value={choice}
          type="single"
          onChange={(value) => value && setChoice(value)}
        >
          <ToggleButton value="pass" label="Pass" />
          <ToggleButton value="brake" label="Brake" />
          <ToggleButton value="coast" label="Coast" />
        </ToggleButtonGroup>
        <Text as="p" aria-live="polite">
          {explanations[choice]}
        </Text>
        <Collapsible trigger="How the curves work" defaultIsOpen={false}>
          <VStack gap={3}>
            <Text as="p">
              A skewed quintic fits two five-second curves in Frenet coordinates. One tracks
              progress along a smoothed road reference. The other tracks sideways motion. The
              planner carries acceleration into the next plan.
            </Text>
            <Text as="p">
              It tries 12 learned speed and distance pairs and three lane-change timings. It also
              checks four acceleration levels, coasting and six braking levels toward each lane
              center. At rest, coasting and braking collapse into one hold.
            </Text>
            <Text as="p">
              The planner favors the right lane when clear and moves back before a lane ends. If
              every path fails, it first tries to stay on the road for the next step. Then it
              minimizes combined road and traffic penalties, breaking ties by score.
            </Text>
          </VStack>
        </Collapsible>
      </VStack>
      <Forecast plan={plan} selected={selected} />
    </>
  );
}

function Costs({ plan }) {
  return (
    <>
      <VStack gap={4} className="guide-copy">
        <Heading level={2}>What earns a pass?</Heading>
        <Text type="large" as="p">
          The planner rewards progress and subtracts three penalties. The highest score wins among
          paths that stay on the road and clear other cars.
        </Text>
        <List edge="flush" hasDividers>
          {plannerCostTerms.map(({ term, label, Icon, description }) => (
            <ListItem
              key={term}
              label={label}
              description={<Text>{description}</Text>}
              startContent={<Icon size={20} aria-hidden="true" />}
              endContent={
                <Text type="code">
                  {term === 'progress' ? '+' : plan.best.costTerms[term] > 0 && '−'}
                  {plan.best.costTerms[term].toFixed(2)}
                </Text>
              }
            />
          ))}
        </List>
        <HStack hAlign="between">
          <Text type="large">Winning score</Text>
          <Text type="code">{plan.best.score.toFixed(2)}</Text>
        </HStack>
      </VStack>
      <VStack gap={4} className="guide-demo">
        <CostSwarm selected={plan.best} candidates={plan.feasible} costColors={plan.colors} />
        <Text as="p">
          Orange markers show the selected path. Higher dots mean more progress or a smaller
          penalty. Nearby values can share a dot. The penalty columns use a logarithmic scale to
          make small differences visible.
        </Text>
        <Text as="p">
          Guppy colors run from orange through red and purple to blue. Purple marks the 64th lowest
          feasible cost when it falls between the extremes. Infeasible paths appear in blue when
          enabled.
        </Text>
      </VStack>
    </>
  );
}

function Traffic() {
  return (
    <>
      <VStack gap={4} className="guide-copy">
        <Heading level={2}>Mind the gap</Heading>
        <Text type="large" as="p">
          The car behind wants to reach 18 m/s. How much room does it need before it can accelerate?
          Move the gap slider to find the point where it stops braking.
        </Text>
        <Text as="p">
          Traffic cars use the Intelligent Driver Model. Each one adjusts its acceleration based on
          its desired speed, the gap ahead and how quickly it’s closing that gap.
        </Text>
        <Heading level={3}>Traffic along the route</Heading>
        <Text as="p">
          New cars enter the route ahead as others fall behind. On multilane roads, drivers
          occasionally change lanes when there’s room. On two-way streets, watch for oncoming cars
          before passing. Drivers can cross at junctions where streets connect. The default trip
          repeats the same traffic pattern. Choosing a destination generates a fresh one.
        </Text>
        <Heading level={3}>Pedestrians</Heading>
        <Text as="p">
          Pedestrians appear as disks at crosswalks. The map shows recorded crossings and adds
          stripes at some small intersections. Some pedestrians cross on their own schedule. Others
          time their crossing to your approach and pause in your lane. When they hear the siren,
          pedestrians wait at the curb or finish crossing to clear the ambulance’s path.
        </Text>
      </VStack>
      <Following />
    </>
  );
}

const panels = { drive: Drive, map: Stockholm, planner: Planner, cost: Costs, traffic: Traffic };

export default function HighwayAbout({ title, onClose }) {
  const dialog = useRef(null);
  const [topic, setTopic] = useState('drive');
  const [plan] = useState(openingPlan);
  useLayoutEffect(() => {
    const page = dialog.current;
    page.showModal();
    return () => page.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      id="highway-about"
      className="highway-about"
      aria-labelledby="guide-title"
      onCancel={onClose}
    >
      <Layout
        header={
          <header className="guide-header">
            <HStack hAlign="between" vAlign="center" gap={3}>
              <Heading level={1} id="guide-title">
                {title}
              </Heading>
              <HStack vAlign="center" gap={4}>
                <Text type="supporting" className="guide-status">
                  <Pause size={15} aria-hidden="true" /> Simulation paused
                </Text>
                <Button
                  label="Back to drive"
                  variant="primary"
                  icon={<ArrowLeft size={18} />}
                  onClick={onClose}
                />
              </HStack>
            </HStack>
            <TabList
              role="tablist"
              aria-label="Planner guide"
              value={topic}
              onChange={setTopic}
              size="lg"
            >
              {topics.map(({ id, label, Icon }) => (
                <Tab
                  key={id}
                  id={`guide-tab-${id}`}
                  panelId={`guide-${id}`}
                  value={id}
                  label={label}
                  icon={<Icon size={18} />}
                />
              ))}
            </TabList>
          </header>
        }
        content={
          <LayoutContent padding={0} key={topic} label="Planner guide">
            {topics.map(({ id }) => {
              const Panel = panels[id];
              return (
                <section
                  key={id}
                  id={`guide-${id}`}
                  aria-labelledby={`guide-tab-${id}`}
                  role="tabpanel"
                  hidden={topic !== id}
                  className="guide-spread"
                >
                  {topic === id && <Panel plan={plan} />}
                </section>
              );
            })}
          </LayoutContent>
        }
      />
    </dialog>
  );
}
