import { Collapsible } from '@astryxdesign/core/Collapsible';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';

export default function HighwayAbout() {
  return (
    <section id="highway-about" className="highway-about" aria-label="About the planner">
      <Collapsible trigger="About the simulator" defaultIsOpen={false} className="highway-details">
        <Text as="p" type="body">
          The north-up map shows Davis, California. A shortest-path search connects the freeway,
          ramps and neighborhood waypoints using OpenStreetMap road directions. The simulator rounds
          corners and sets its own speeds for bends and road types. It simplifies lanes and traffic
          rules. Use the leg selector to start a fresh traffic scene anywhere on the route.
        </Text>
        <Text as="p" type="body">
          The orange car follows the selected orange path. The grey trail behind it shows where it
          has been. Candidate paths use the Ocean color scale, from dark blue for lower cost to pale
          green for higher cost. Light grey bands show predicted traffic footprints, and red circles
          mark current collisions.
        </Text>
      </Collapsible>
      <Collapsible trigger="About the map" defaultIsOpen={false} className="highway-details">
        <Text as="p" type="body">
          The route leaves I-80 at Richards Boulevard, continues straight on E Street past 2nd
          Street and turns left on 3rd Street. It returns to I-80 via D and 1st Streets.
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
          resulting paths, then scores the best candidate, six weighted combinations of the 64 best
          candidates, and their average before selecting a path.
        </Text>
        <Text as="p" type="body">
          On I-80, the planner compares three lanes. It favors staying right when clear and must
          return to the exit lane before the ramp. The planner predicts traffic five seconds ahead
          at its current speed along the route or across the intersection. The ego executes the
          first step of its selected path and replans.
        </Text>
      </Collapsible>
      <Collapsible
        trigger="About the cost function"
        defaultIsOpen={false}
        className="highway-details"
      >
        <Text as="p" type="body">
          The score combines four terms.
        </Text>
        <List listStyle="disc" density="compact">
          <ListItem
            label={
              <Text type="body">Forward progress rewards distance along the selected route.</Text>
            }
          />
          <ListItem
            label={
              <Text type="body">
                Road boundary penalty grows quadratically when a path approaches or crosses the
                edge.
              </Text>
            }
          />
          <ListItem
            label={
              <Text type="body">
                Traffic penalty grows quadratically as predicted separation from another car
                shrinks.
              </Text>
            }
          />
          <ListItem
            label={
              <Text type="body">
                The speed penalty increases above the local target, which falls before tight turns.
              </Text>
            }
          />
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
          traffic enters selected intersections when the lead cars leave a gap.
        </Text>
      </Collapsible>
    </section>
  );
}
