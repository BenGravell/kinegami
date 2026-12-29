import { Collapsible } from '@astryxdesign/core/Collapsible';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { plannerCostTerms } from './costTerms.js';

export default function HighwayAbout() {
  return (
    <section id="highway-about" className="highway-about" aria-label="About the planner">
      <Collapsible trigger="About the simulator" defaultIsOpen={false} className="highway-details">
        <Text as="p" display="block" type="body">
          Turn on Choose destination, then click or tap an unhatched road to drive there. Turn it
          off to hide the hatching. Drag to pan, scroll or pinch to zoom, and twist two fingers or
          hold Shift and drag horizontally to rotate. Center on ego puts the car in the middle with
          forward up. Ego lock keeps the view fixed relative to the car as it moves. Turn it off to
          hold the view in place. Show all Stockholm opens the city view. The minimap keeps north at
          the top. A shortest-path search connects the freeway, ramps and neighborhood waypoints
          using OpenStreetMap road directions. The simulator rounds corners and sets its own speeds
          for bends and road types. It simplifies lanes and traffic rules. Use the leg selector to
          start a fresh traffic scene anywhere on the route.
        </Text>
        <Text as="p" display="block" type="body">
          The translucent orange band shows the car’s planned trajectory. Light grey bands show
          predicted traffic footprints. Use Scene visibility to show candidate trajectories.
          Feasible candidate paths use the Guppy color scale, from orange for lower cost through red
          and purple to blue for higher cost. The purple midpoint marks the 64th lowest feasible
          cost when it lies between the best and worst feasible costs. Infeasible paths are blue and
          can be shown using the Infeasible trajectories visibility toggle.
        </Text>
      </Collapsible>
      <Collapsible trigger="About the map" defaultIsOpen={false} className="highway-details">
        <Text as="p" display="block" type="body">
          The original Stockholm route starts on Route 75 east towards Globen, exits at Sofielund
          into Slakthusområdet, then rejoins Nynäsvägen north and crosses Johanneshovsbron into
          Södermalm, finishing above Hammarbyslussen.
        </Text>
        <Text as="p" display="block" type="body">
          The circular map spans 11.5 km and extends roughly 1.5 km or more beyond the ring road.
          The proposed eastern link defines the map extent only. Tunnels appear as cutaways. Road
          widths use <a href="https://www.nvdb.se/">Trafikverket NVDB</a> and OpenStreetMap where
          available. Other roads use estimated widths. Lane spacing is modeled separately. Building
          outlines, trees and paths come from OpenStreetMap. Roof details, shadows and parking
          stripes are illustrated. The ground texture uses a color-adjusted crop of the{' '}
          <a href="https://esa-worldcover.org/en/data-access">
            ESA WorldCover 2021 Sentinel-2 composite
          </a>{' '}
          (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>). © ESA WorldCover
          project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA
          WorldCover consortium.
        </Text>
        <Text as="p" display="block" type="body">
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
        <Text as="p" display="block" type="body">
          Choose a planner in Scene visibility. Legendre learns acceleration and steering from
          recorded drives. Frenet cubic tries a grid of final speeds and positions.
        </Text>
        <Text as="p" display="block" type="body">
          Skewed quintic chooses a finishing position and speed along the road in Frenet
          coordinates. It fits separate five-second curves for progress and lateral offset along a
          smoothed road reference. The planner uses 12 learned speed and distance pairs and three
          timings for lane changes. It carries the curve’s acceleration into the next plan. Each
          tick also checks four acceleration levels, coasting and six braking levels toward each
          lane center. At rest coasting and braking reduce to a single hold. All feasible paths
          compete on score.
        </Text>
        <Text as="p" display="block" type="body">
          Each planner selects the highest-scoring path that passes both road and traffic checks. If
          every candidate is infeasible, the planner prioritizes keeping the car on the road for the
          next step. It then minimizes the combined road and traffic penalty and breaks ties by
          score.
        </Text>
        <Text as="p" display="block" type="body">
          The planner uses the mapped lane count along the route. It favors staying right when clear
          and starts moving back before a lane ends. The planner predicts traffic five seconds ahead
          at its current speed along the route or across the intersection. The ego follows the first
          step of its selected path and replans.
        </Text>
      </Collapsible>
      <Collapsible
        trigger="About the cost function"
        defaultIsOpen={false}
        className="highway-details"
      >
        <Text as="p" display="block" type="body">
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
        <Text as="p" display="block" type="body">
          Boundary and traffic penalties are summed across the rollout.
        </Text>
      </Collapsible>
      <Collapsible trigger="About the actors" defaultIsOpen={false} className="highway-details">
        <Text as="p" display="block" type="body">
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
