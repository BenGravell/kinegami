import { Collapsible } from '@astryxdesign/core/Collapsible';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';

export default function HighwayAbout() {
  return (
    <section id="highway-about" className="highway-about" aria-label="About the planner">
      <Collapsible trigger="About the simulator" defaultIsOpen={false} className="highway-details">
        <Text as="p" type="body">
          The road has two 3.4 m lanes and a centerline made from two overlapping bends. The speed
          limit is 20 m/s. The ego car follows a kinematic model: acceleration changes its speed and
          curvature changes its heading.
        </Text>
        <Text as="p" type="body">
          The orange car follows the selected orange path. The grey trail behind it shows where it
          has been. Candidate paths use the Ocean color scale, from dark blue for lower cost to pale
          green for higher cost. Light grey bands show predicted traffic footprints, and red circles
          mark current collisions.
        </Text>
      </Collapsible>
      <Collapsible
        trigger="About the ego planner"
        defaultIsOpen={false}
        className="highway-details"
      >
        <Text as="p" type="body">
          The planner rolls out actions from a speed-dependent action dictionary around a
          road-following baseline for each lane, including mirrored steering and braking options. It
          scores the resulting paths, then scores the best candidate, six weighted combinations of
          the 64 best candidates, and their average before selecting a path.
        </Text>
        <Text as="p" type="body">
          Other actors are predicted toward their target lane five seconds ahead at their current
          speed. An actor changing lanes targets its destination lane; otherwise it targets its
          current lane. The ego executes the first step of its selected path and replans.
        </Text>
      </Collapsible>
      <Collapsible
        trigger="About the cost function"
        defaultIsOpen={false}
        className="highway-details"
      >
        <Text as="p" type="body">
          The score combines three terms:
        </Text>
        <List listStyle="disc" density="compact">
          <ListItem
            label={
              <Text type="body">
                Forward progress rewards distance along the road’s x direction.
              </Text>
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
        </List>
        <Text as="p" type="body">
          Boundary and traffic penalties are summed across the rollout.
        </Text>
      </Collapsible>
      <Collapsible trigger="About the actors" defaultIsOpen={false} className="highway-details">
        <Text as="p" type="body">
          Traffic cars follow the Intelligent Driver Model, adjusting acceleration for their desired
          speed, following gap, and relative speed to the car ahead. They periodically attempt a
          lane change when the target lane has enough space; a change takes four seconds.
        </Text>
      </Collapsible>
    </section>
  );
}
