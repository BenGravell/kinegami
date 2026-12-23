import { Collapsible } from '@astryxdesign/core/Collapsible';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { plannerCostTerms } from './costTerms.js';

export default function HighwayAbout() {
  return (
    <section id="highway-about" className="highway-about" aria-label="About the planner">
      <Collapsible trigger="About the simulator" defaultIsOpen={false} className="highway-details">
        <Text as="p" type="body">
          The north-up map shows the selected mission in Davis, California or Stockholm, Sweden. A
          shortest-path search connects the freeway, ramps and neighborhood waypoints using
          OpenStreetMap road directions. The simulator rounds corners and sets its own speeds for
          bends and road types. It simplifies lanes and traffic rules. Use the leg selector to start
          a fresh traffic scene anywhere on the route, or choose another mission below it.
        </Text>
        <Text as="p" type="body">
          The orange car follows the selected orange path. The grey trail behind it shows where it
          has been. Feasible candidate paths use the Guppy color scale, from orange for lower cost
          through red and purple to blue for higher cost. The purple midpoint marks the worst
          elite's cost when it lies between the best and worst feasible costs. Infeasible paths are
          blue and can be shown using the Infeasible trajectories visibility toggle. Light grey
          bands show predicted traffic footprints, and red circles mark current collisions.
        </Text>
      </Collapsible>
      <Collapsible trigger="About the map" defaultIsOpen={false} className="highway-details">
        <Text as="p" type="body">
          The Davis route leaves I-80 at Richards Boulevard, continues straight on E Street past 2nd
          Street and turns left on 3rd Street. It returns to I-80 via D and 1st Streets. The
          Stockholm route starts on Route 75 east towards Globen, exits at Sofielund into
          Slakthusområdet, then rejoins Nynäsvägen north and crosses Johanneshovsbron into
          Södermalm, finishing above Hammarbyslussen.
        </Text>
        <Text as="p" type="body">
          Map data{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap contributors
          </a>
          , available under the{' '}
          <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">
            Open Database License
          </a>
          .
        </Text>
      </Collapsible>
      <Collapsible
        trigger="About the ego planner"
        defaultIsOpen={false}
        className="highway-details"
      >
        <Text as="p" type="body">
          The planner rolls out actions from a speed-dependent action dictionary around a baseline
          for each available lane, including mirrored steering and braking options. It scores the
          resulting paths and retains up to 64 safety-feasible elites. It scores six weighted
          combinations of the elites and their average, checks their safety, and selects the best
          feasible path. If every candidate is infeasible, it executes the candidate with the lowest
          combined road and traffic penalty and replans.
        </Text>
        <Text as="p" type="body">
          On the freeway, the planner compares three lanes. It favors staying right when clear and
          must return to the exit lane before the ramp. The planner predicts traffic five seconds
          ahead at its current speed along the route or across the intersection. The ego executes
          the first step of its selected path and replans.
        </Text>
      </Collapsible>
      <Collapsible
        trigger="About the cost function"
        defaultIsOpen={false}
        className="highway-details"
      >
        <Text as="p" type="body">
          The cost chart uses four icons to show the terms that make up the score. Higher bars
          indicate more progress or lower penalties. The whiskers show the individual candidate
          values, using the same colors as the trajectories. Each orange line marks the selected
          trajectory's value across the whiskers.
        </Text>
        <List density="compact" edge="flush">
          {plannerCostTerms.map(({ term, Icon, description }) => (
            <ListItem
              key={term}
              startContent={<Icon size={20} aria-hidden="true" />}
              align="first-line"
              label={<Text type="body">{description}</Text>}
            />
          ))}
        </List>
        <Text as="p" type="body">
          Boundary and traffic penalties are summed across the rollout.
        </Text>
      </Collapsible>
      <Collapsible trigger="About the actors" defaultIsOpen={false} className="highway-details">
        <Text as="p" type="body">
          Traffic cars follow the Intelligent Driver Model, adjusting acceleration for their desired
          speed, following gap, and relative speed to the car ahead. The first freeway stretch
          starts with a clear passing lane. On the return, two slow cars drive side by side. Cross
          traffic enters selected intersections when the lead cars leave a gap. In Slakthusområdet,
          queues build up at junctions and a platoon on Charkmästargatan crosses Slakthusgatan,
          creating stop-and-go traffic that the ego must navigate.
        </Text>
      </Collapsible>
    </section>
  );
}
