import { Collapsible } from '@astryxdesign/core/Collapsible';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { plannerCostTerms } from './costTerms.js';

export default function HighwayAbout() {
  return (
    <section id="highway-about" className="highway-about" aria-label="About the planner">
      <Collapsible trigger="About the simulator" defaultIsOpen={false} className="highway-details">
        <Text as="p" type="body">
          The north-up map shows the selected mission in Davis, Stockholm, Richardson, Boston,
          Austin or Södertälje. A shortest-path search connects the freeway, ramps and neighborhood
          waypoints using OpenStreetMap road directions. The simulator rounds corners and sets its
          own speeds for bends and road types. It simplifies lanes and traffic rules. Use the leg
          selector to start a fresh traffic scene anywhere on the route, or choose another mission
          below it.
        </Text>
        <Text as="p" type="body">
          Turn on Planned trajectory in Scene visibility to see the orange path selected for the ego
          car. Feasible candidate paths use the Guppy color scale, from orange for lower cost
          through red and purple to blue for higher cost. The purple midpoint marks the 64th lowest
          feasible cost when it lies between the best and worst feasible costs. Infeasible paths are
          blue and can be shown using the Infeasible trajectories visibility toggle. Light grey
          bands show predicted traffic footprints.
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
          In Richardson, take US 75 north from Arapaho Road and exit for Campbell Road. Follow
          Campbell Road west and turn right onto University Parkway. Take the roundabout to Loop
          Road SW westbound, turn right on Drive H, then left on Franklyn Jenifer Drive. Turn right
          on Waterview Parkway and right again onto the eastbound frontage road to reach the
          President George Bush Turnpike on-ramp.
        </Text>
        <Text as="p" type="body">
          In Boston, head northwest from 275 Medford Street. Follow Main Street and Mishawum Street
          to Rutherford Avenue. Turn right onto the entrance loop and follow signs for MA-28 South
          and MA-3 North. Take the Leverett Connector to Storrow Drive, then exit at Kenmore Square.
          Follow Beacon Street and Commonwealth Avenue to Brookline Avenue. The drive ends at Jersey
          Street beside Fenway Park.
        </Text>
        <Text as="p" type="body">
          In Austin, leave 7802 Jenner Cove via Quadros Pass, Taranto Drive and Tamayo Drive. Follow
          Dallas Drive and Blackfoot Trail to McNeil Drive. Turn onto Oak Knoll Drive, then left
          onto the southbound Research Boulevard frontage road. Turn right into the station driveway
          at 11570 Research Boulevard.
        </Text>
        <Text as="p" type="body">
          In Södertälje, start southbound on E4/E20 just past Trafikplats Moraberg. Follow E20 at
          Saltskog Östra and take the exit signed for Scania. Follow Verkstadsvägen, Hertig Carls
          väg and Uthamnsvägen to Industrivägen. The drive ends at the entrance to Industrivägen 21.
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
          for each available lane, including mirrored steering and braking options. It selects the
          highest-scoring path that passes both road and traffic checks. If every candidate is
          infeasible, the planner chooses the path with the lowest combined road and traffic penalty
          and breaks ties by score.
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
          Each column shows one contribution to the score. Higher dots indicate more progress or
          lower penalties. Penalty columns use a logarithmic scale to show small differences near
          zero. Dots show candidate values and can group nearby values. Orange markers at the sides
          show the selected trajectory.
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
