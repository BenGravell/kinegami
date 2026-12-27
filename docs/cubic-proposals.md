# Learning where a five-second cubic should end

Keep the Cartesian cubic, lane targets, physical checks and scorer. Learn a small menu of ways to change speed. The planner still decides which one fits the road and traffic.

## What gets compressed

Take two five-second windows from each of 80,495 AV2 tracks. Integrate the magnitude of the archived velocity with the trapezoid rule, then subtract the distance the car would cover at constant initial speed. A turn and a straight road can now share a speed profile. The method discards lateral motion and does not need lane labels.

With normalized time u = t / 5, a straight-line cubic's distance beyond cruising is

    2.5 Δv u² + r (3u² − 2u³)

Δv is the change in speed. The distance adjustment r measures how much farther the car travels than it would with constant acceleration to the same final speed. For example, one learned pair is (+3.073 m/s, +1.547 m). Starting at 10 m/s it aims for 13.073 m/s after 59.23 m. The car gains more speed early and eases off later. Changing r keeps both endpoint speeds fixed.

Project each 50-sample distance trace onto these two basis functions using QR. Run k-means in the orthonormal coordinates so distance reflects trajectory error in metres. Convert the 12 centers back to pairs. The dictionary needs 24 floats (96 bytes at float32 precision). A four-bit index can identify the nearest prototype given a starting speed. This is a lossy description of longitudinal motion only.

For the story, show a recorded car beside a constant-speed ghost, then plot the gap over time. Overlay the 12 curves, highlight the closest and replay it from a different starting speed. Finally fan the same proposals out over the available lanes. Show one example where traffic rules out the closest match.

## Coverage experiment

Split by scenario UUID before fitting (128,970 training windows and 32,020 held out within AV2 train). Each entry is the best available longitudinal RMS distance error per window, in metres, after straight-line acceleration and sampled forward-speed checks. This measures coverage, independent of the planner's scoring. The nine speeds include a reachable approximation to the 20 m/s limit. Cruise and reachable stop are additional shared candidates.

| Proposal set | Pairs before extras | Mean | Median | P90 | P99 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Current grid | 45 | .421 | .401 | .749 | 1.002 |
| Nine speeds plus 12 learned | 21 | .415 | .351 | .817 | 1.408 |
| Reduced grid control | 33 | .469 | .436 | .848 | 1.257 |
| Hybrid, wider choices at speed indices 2, 4, 6 | 33 | .370 | .318 | .702 | 1.231 |
| Low, middle and limit anchors alone | ≤21 | .585 | .516 | 1.114 | 1.805 |
| Same anchors plus 12 learned | ≤33 | .391 | .331 | .762 | 1.340 |

All sets keep zero adjustment at every speed. Wider choices add ±3 and ±6 m at selected speeds. The control uses indices 1, 2, 3, 5, 6, 7. Deduplicate the limit index when it overlaps another anchor. Clamp learned final speeds at zero. The full grid still covers the tail better. These comparisons informed the choice of variant, so reserve fresh scenarios for a confirmatory evaluation.

## Short closed-loop runs

Use the low, middle and limit anchors plus learned pairs. Retry the original grid if the winner is emergency braking or infeasible. Without that retry the targeted variant selected emergency braking on three Stockholm ticks. The retry changes subsequent states.

| Run | Mean progress per start | Scored paths per tick incl. retries | Mean absolute change in acceleration per tick (m/s²) | ms/tick |
| --- | ---: | ---: | ---: | ---: |
| Highway grid | 165.89 m | 213 | .112 | 7.72 |
| Highway guarded | 166.21 m | 185 | .113 | 6.86 |
| Stockholm grid | 48.78 m | 165 | .131 | 24.57 |
| Stockholm guarded | 49.12 m | 143 | .087 | 21.05 |

Ten seeded highway starts for ten seconds each and all twelve Stockholm leg starts for five seconds each, at 10 Hz. Both had zero collisions, infeasible winners and emergency selections after retries. Two of 600 Stockholm ticks retried. Acceleration changes use longitudinal acceleration with zero contribution on the first tick. Timings are a single Node run including simulation overhead. Treat them as indicative. The anchor-only run also achieved 166.01 m on the highway, so the small progress difference cannot be credited to learning alone.

Before shipping, run full missions, stopped starts, cut-ins and sharp turns. Measure worst-case retry latency, clearance, sustained stalls and acceleration changes. Compare against hand-built grids at matched scored-path counts. A retry cannot fix a feasible but poor choice. Consider reserving a few rare braking profiles if the tail matters.

## Reproduce from the repository root

With the pinned corpus, NumPy, PyArrow and Node 24 installed, run

    python scripts/explore_cubic.py
    node scripts/explore_cubic.mjs guarded full

Omit the mode names to run all variants. The Node experiment freezes the printed pairs and instruments the planner in memory using module load hooks. Review the source substitutions after changes to the planner loops. The app is unchanged.

## Passing and terminal timing

Run 'node scripts/explore_passing.mjs' with Node 24. This isolated experiment uses the current scorer and 10 Hz production simulation on a straight road. The ego starts at 18 m/s behind a car traveling at 11 m/s, with an empty adjacent lane. Each run lasts eight seconds. Crossing means the rear axle reaches the other side of the divider. Passing means it is in that lane at least five metres ahead of the leader. Neither measures settling or returning.

| Planner at 30 m gap | Lateral travel after 1 s | Crossing | Passing | Peak absolute lateral acceleration |
| --- | ---: | ---: | ---: | ---: |
| Legendre | .97 m | 1.6 s | 4.1 s | 2.94 m/s² |
| Cubic position | .32 m | 3.1 s | 6.1 s | .80 m/s² |
| Quintic, five seconds | .18 m | 3.0 s | 5.3 s | .61 m/s² |
| Quintic, 3.2 s lateral deadline | .61 m | 1.6 s | 4.7 s | 1.92 m/s² |
| Same plus early speed-limit targets | .61 m | 1.7 s | 4.2 s | 1.92 m/s² |

The last variant finished 0.1 s behind Legendre at all six gaps (20–45 m in 5 m increments). It adds two lane-center candidates per lane, reaching the speed limit in 1.5 or 2.5 seconds and cruising thereafter. The lateral clock counts down while the target lane stays the same. The lane can change on each replan. With the 3.2 s clock reset every tick, crossing at the 30 m gap slipped to 1.9 s. The durations are hand-selected probes. No passing labels were learned.

The quintic constraints are position, velocity and acceleration at both ends. Carry the selected polynomial's exact acceleration at the executed sample. In world coordinates this is tangential acceleration times the unit tangent plus speed squared times curvature times the unit normal. Carry steering separately near rest. This preserves acceleration continuity during normal replans, with no guarantee of jerk continuity. On a bend use road-relative lateral motion or a road-following continuation with matched derivatives. Zero world acceleration at the end of a bend would incorrectly remove centripetal acceleration.

Optional 'python scripts/explore_shifts.py' scans the local 1,000-scene pilot cache. It found 35 vehicle tracks with nearly parallel entry and exit, a 2.9–4.1 m shift and a good quintic fit in a seven-second window. Median fitted duration was 5.6 s. These geometry proxies can include road bends, favor complete smooth shifts and do not establish passing intent. For training, use lane adjacency, observed lane occupancy and relative progress past a slower leader. Separate follow, change and pass examples before clustering. Include time to lane center and time to target speed in each template. Evaluate on disjoint scenes with rear traffic, blocked lanes, cut-ins and curves.

## Fixed horizon with learned skew

This formulation supersedes the duration proposal above. Select Skewed quintic under Scene visibility in the simulator. Every plan spans five seconds, including every replan. Legendre remains the default.

Let u = t / 5 and r = exp(k). Evaluate the lateral quintic at

    z = r u / (1 - u + r u)

This multiplies the odds u / (1 - u) by r. The map is smooth and increasing with fixed endpoints. Positive k advances the motion, negative k delays it. For a lane change starting and ending with zero lateral speed and acceleration, lateral progress is 10z³ − 15z⁴ + 6z⁵. Halfway occurs at 5 / (1 + r) seconds. That is a property of the curve, never a learned deadline.

At each tick, convert the inherited lateral velocity and acceleration into derivatives with respect to z before solving the quintic. For a physical trajectory d = P(z), P' = d' / z' and P'' = (d'' − P' z'') / (z')². Carry the selected curve's exact derivatives at 0.1 s. The resulting trajectory is rational in physical time. A quintic in real time has no spare coefficient once all six boundary conditions are fixed.

Keep longitudinal time unwarped. Each learned pair selects a speed change and distance adjustment. With forward speed v, use terminal speed w = max(0, v + Δv) and distance 2.5(v + w) + residual. Terminal acceleration is zero in road coordinates. The road supplies target lane centers. Use one of three learned skews for lateral motion. This gives 36 combinations from 27 floats, or 108 bytes at float32 precision. The simulation also includes cruise, stop and speed-limit anchors.

### Fit and evaluation

Run from the root with the local 1,000-scene map cache for fitting. The saved JSON is sufficient for the Node experiments.

    python scripts/learn_terminal.py
    node scripts/explore_skew.mjs
    node scripts/explore_skew.mjs --blocked
    node scripts/explore_skew.mjs --mission

The extractor follows unambiguous non-intersection lane successors and projects vehicle tracks into longitudinal and lateral coordinates. It takes overlapping five-second windows at one-second spacing and splits by scenario. Lane-change proxies require near-parallel entry and exit, a 2.6–4.4 m shift and an adjacent lane at the endpoint. They are not verified passes. Fit skew by least squares over a grid from −1 to 1. Cluster the reconstructed longitudinal curves and lateral shapes independently. Training used 4,679 windows including 76 shifts. The small test set and exploratory model selection limit generalization.

| Skew menu | Mean best lateral RMS | Mean best joint RMS |
| --- | ---: | ---: |
| Zero | .533 m | 1.123 m |
| Hand-picked −.5, 0, .5 | .383 m | 1.033 m |
| Learned −.516, .140, .737 | .364 m | 1.021 m |

These are oracle reconstruction errors over 18 held-out shift windows, using a nominal 3.4 m lane and zero initial acceleration and lateral velocity. The learned menu has three times as many options as zero. The equal-size control shows the incremental benefit of fitting. Forward and lateral errors are measured in road coordinates.

In the same straight passing setup as above, the learned menu completed passes in 3.8, 3.9, 4.5, 5.1, 5.7 and 6.3 seconds for gaps of 20 through 45 m. With zero skew those times were 7.0, 6.0, 5.5, 5.1, 5.7 and 6.3 seconds. With a second vehicle initially alongside at 18 m/s, the 20 m crossing moved from 1.6 to 3.0 seconds. No collisions occurred in these short runs. With the adjacent lane occupied, the initial winner stayed in its own lane. The original prototype assigned a skew to this straight path. The integrated planner collapses equivalent straight paths to one choice.

### Stockholm integration

The simulator reads the saved dictionary from web/src/features/planner/terminalStates.json. The two columns in each longitudinal row are speed change (m/s) and distance adjustment (m). The planner measures the local length of the offset lane in world coordinates before advancing map station. It checks speed changes and world heading changes at 10 Hz. These sampled checks do not prove continuous-time feasibility. The inherited derivatives are exact in the two polynomial coordinates. Map interpolation, route changes and fallback can introduce discontinuities in world acceleration.

When no quintic passes the physical, traffic and road checks, the existing cubic planner retries the tick. Its normal emergency behavior remains available. The next quintic starts with zero acceleration in road coordinates after a fallback or switch from another planner.

A complete default Stockholm run took 4,661 steps with eight passes, four cubic retries and zero collisions. This is a deterministic simulation check on one itinerary. The pilot cache used for fitting is optional for running the application and is separate from the pinned ego corpus.
