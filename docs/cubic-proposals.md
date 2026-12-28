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

Keep longitudinal time unwarped. Each learned pair selects a speed change and distance adjustment. With forward speed v, use terminal speed w = max(0, v + Δv) and distance 2.5(v + w) + residual. Terminal acceleration is zero in road coordinates. The road supplies target lane centers. Use one of three skew values for lateral motion. This gives 36 combinations from 27 floats, or 108 bytes at float32 precision. The simulation also includes cruise, stop and speed-limit anchors.

### Full training split

The original 1,000-scene pilot found 76 training shifts and 18 evaluation shifts. The full extraction applied the shared track-quality checks and six-window grid to all 199,908 AV2 training scenarios. It retained 433,255 quality-checked vehicle and bus tracks. The map and motion filters retained 455,377 road-relative windows from 84,825 scenarios, including 6,824 adjacent-lane shifts on 5,091 distinct scenario/track pairs. Overlapping windows can describe the same maneuver. These shifts are geometric proxies for lane changes. Passing intent is unknown.

The source-slice split reserved 90,230 windows including 1,339 shifts for evaluation. The remaining 365,147 windows including 5,485 shifts supplied 12 longitudinal centers and two lateral skews. Fit each shift by least squares over a grid from −1 to 1. Use the 25th and 75th percentiles alongside zero skew.

| Skew menu | Mean best lateral RMS | Mean best joint RMS | Time to pass, 20 m gap |
| --- | ---: | ---: | ---: |
| Zero | .471 m | .883 m | Over 8 s |
| Hand-picked −.5, 0, .5 | .333 m | .802 m | 4.8 s |
| Cluster centers −.480, .099, .643 | .335 m | .803 m | — |
| Training percentiles −.50, .14, .72 | .336 m | .803 m | 3.9 s |
| Quartiles and zero −.22, 0, .46 | .360 m | .819 m | 5.1 s |

The errors are best achievable over the candidate set on the 1,339 held-out shift windows. They assume a 3.4 m lane and zero initial acceleration and lateral velocity. The quartile menu reduces the timing extremes at a cost of 2.4 cm in mean lateral error compared with the previous percentiles.

For initial gaps of 20 through 45 m at 5 m intervals, passes took 5.1, 4.1, 4.5, 5.1, 5.7 and 6.3 seconds. With an adjacent vehicle initially alongside at 18 m/s, the 20 m crossing moved from 2.1 to 3.2 seconds. No collisions occurred in these short runs.

See [data sources](data_sources.md#road-relative-terminal-state-corpus) for extraction and verification. To refit from the local packed Parquet and evaluate the simulator, run

    python -m scripts.learn_terminal
    node scripts/explore_skew.mjs
    node scripts/explore_skew.mjs --blocked
    node scripts/explore_skew.mjs --mission

### Stockholm integration

The skewed quintic planner fits station and signed normal offset on a smooth lane reference. Only the offset uses skew. At each metre it filters the mapped lane positions (including ramp offsets) with a Gaussian-weighted quadratic fit using a 4 m standard deviation on local streets and 10 m on fast roads. Each kernel extends four standard deviations in both directions. The weight of the wider kernel rises linearly from zero at 11 m/s to one at 20 m/s based on the mapped speed limit. A triangular average over 20 m on each side smooths the transition between kernels. A cubic B-spline supplies continuous position, tangent and curvature. The filter compensates for the spline's smoothing of broad bends.

The planner projects the rear axle onto this reference at every replan. It accounts for changing station scale and rotation of the tangent when converting velocity and acceleration between road and world coordinates. It projects the generated world positions back onto the original map for clearance, traffic and progress checks. Each interval's speed change gives its longitudinal acceleration. Heading change divided by midpoint travel gives curvature. The physical checks, comfort penalty and playback use lateral acceleration equal to curvature times squared midpoint speed.

The simulator reads the saved dictionary from web/src/features/planner/terminalStates.json. The two columns in each longitudinal row are speed change (m/s) and distance adjustment (m). The planner measures the local length of the offset lane in world coordinates before advancing map station. It checks speed changes and world heading changes at 10 Hz. These sampled checks do not prove continuous-time feasibility. The inherited derivatives are exact in the two polynomial coordinates. Map interpolation, route changes and switching to constant acceleration can introduce discontinuities in world acceleration.

Every tick also samples constant longitudinal acceleration at +0.5, +1, +2 and +3 m/s², coasting and braking at 0.5, 1, 2, 3, 4.5 and 6 m/s² for every lane center. All use the same physical travel distance r = v₀t + at²/2. For braking, t is capped at v₀/|a|. Once stopped the car holds its pose. At rest coasting and the six braking levels collapse to one hold.

Steering follows the smoothed road with a heading error that depends on distance travelled. Write L = max(5 m, 1.5 s × initial speed), u = r/L and θ₀ for the initial heading error. All acceleration levels steer toward a lane center a signed distance Δd away, using θ = [θ₀ + (Δd/L − θ₀)u] exp(−u). This is the critically damped response under the small-angle approximation for lateral motion. The rollout integrates the actual sine and cosine of θ. A car can start moving toward an open lane without steering in place.

The planner selects the highest-scoring feasible path across quintics and constant accelerations. If the physical checks reject every candidate, it generates a straight emergency stop. If all paths fail the road or traffic checks, the shared scorer prioritizes the next step staying on the road and minimizes road and traffic penalties.

### Lateral sampling

The planner targets a maximum spacing of 35 cm. It divides each half-lane into equal intervals, rounding the interval count up so every divider appears once. With 3.4 m lanes this gives ten 34 cm steps between centers. Beyond each outer center the 1.8 m ego has (3.4 − 1.8) / 2 = 0.8 m available. Three equal steps reach that limit. One, two and three lanes get 7, 17 and 27 targets respectively. The body-center boundary check allows 1 mm as the heading settles. The mapped pavement check still tests all four corners and can reject edge targets.

The Stockholm atlas uses a nominal lane width. In the source OpenStreetMap extract, 813 of 15,580 exported road segments had a `width` tag (3.84% by length). Only 94 had both `width` and `lanes`. None had `width:lanes`. The [Stockholm atlas](stockholm-nvdb.md) retains numeric OSM widths as a fallback for NVDB pavement widths.

At lane centers, all 12 learned speed profiles pair with all three skews. At intermediate and outer targets, each learned profile uses one skew, rotating across adjacent targets. Cruise, speed-limit and stop proposals keep all three skews everywhere. When the car is already settled on the target, all three timings describe the same lateral path, so the planner evaluates it once.

The full-width grid with tapered NVDB and OSM pavement widths completed the default Stockholm itinerary in 4,647 steps with eight passes, no cubic retries and zero collisions. The center-only baseline took 4,652 steps with eight passes, one retry and zero collisions. This is a deterministic check on one itinerary.
