# Stockholm playback profile

At revision `a80d075`, the full 12-leg browser drive reached Mission complete at
5,500.47 m. All 4,832 simulation ticks produced canvas draws. A Node replay
matched every route distance within 0.00001 m and reported no collisions.

## Full browser verification

The final canvas build at `fdc1921` completed all 12 Stockholm legs in
484.15 seconds of wall time for 483.2 seconds of simulation. All 4,832
timestamps, distances and candidate counts matched the original browser
recording exactly. Between the first and last updates, Chromium made 28,099
scene draws. The camera changed position or heading within 4,830 of the
4,831 intervals between planner updates.

| Browser measurement | Original | Final |
| --- | ---: | ---: |
| Median time between completed draws | 99.5 ms | 16.7 ms |
| 95th percentile between completed draws | 118.6 ms | 22.3 ms |
| 99th percentile between completed draws | 143.7 ms | 33.2 ms |
| Median time issuing scene canvas commands | 8.7 ms | 0.6 ms |
| Main-thread long tasks during playback | 277 | 0 |

The simulation continued to advance in 100 ms increments. The slowest
worker planning step took 79.7 ms, excluding projection and message transfer.
Three draw gaps exceeded 100 ms (105, 721 and 517 ms). An independent
requestAnimationFrame observer saw gaps of the same duration, within 1 ms.
Chromium reported no overlapping long task. The trace cannot identify what
delayed those callbacks. The one interval without an intermediate pose
followed the 517 ms gap at simulation time 362.7 s.

## Baseline before the changes

The original simulation advanced 100 ms per timer tick. The scene stayed
still until React committed and useSceneCanvas repainted it.
Even perfectly timed updates move the camera about 2 m at freeway speed.
The largest single heading change was 4.82° at 2,327 m entering Slakthusgatan.
Zoom changed by up to 1.59% in one tick near 3,509 m. These are changes in
the camera transform, measured by replaying the same poses.

Browser timings in ms, median / p95, grouped by the number of paths scored.

| Phase | 133 paths (3,767 ticks) | 399 paths (1,065 ticks) |
| --- | ---: | ---: |
| Simulation including planning | 5.1 / 17.3 | 20.8 / 47.5 |
| Step return to draw start, including React and layout | 7.1 / 11.0 | 10.4 / 18.4 |
| Canvas commands | 8.4 / 12.9 | 10.9 / 17.3 |
| Step start through canvas return | 20.8 / 35.2 | 42.2 / 74.4 |
| Gap between completed draws | 99.4 / 115.7 | 99.6 / 134.5 |

The freeway accounts for 252 of the 277 updates taking over 50 ms.
Only six updates took more than the full 100 ms budget. Variable latency
still matters because a slow draw after a fast one increases the visible hold.
In a separate opening sample without mid-run data transfers, p95 timer spacing
was 101.6 ms, p95 draw spacing was 131.5 ms, and p95 spacing between animation
callbacks observing fresh draws was 132.0 ms.

## Initial experiments

1. **Cull map geometry before drawing.** In two opening controls the median
   canvas time was 9.6 ms. Testing cached street bounds against the camera's
   circumscribed circle plus 10 m reduced 1,433 streets to a median of 10 and
   canvas time to 2.8 ms. Preserve stroke margins, line order and both border
   passes. Hiding candidate lines alone reached 7.2 ms. Verify culling with
   pixel comparisons through turns and at several aspect ratios.
2. **Separate presentation from planning.** Keep the 10 Hz fixed simulation,
   run planning in a worker and interpolate two completed snapshots on
   requestAnimationFrame. A one-tick buffer adds about 100 ms of latency.
   Interpolate position, shortest-angle heading, scale and persistent traffic
   together. Keep overlays in world coordinates, snap on reset or leg jumps,
   and freeze on pause. Keep the bank and road functions in the worker.
   Transfer compact render data to avoid cloning all rollout objects.
3. **Keep the dashboard off the animation loop.** Omitting CostSwarm reduced
   the median step-return-to-draw interval from 11.1–12.0 ms to 4.2 ms.
   The CPU sample attributed 696 samples to reading clientWidth in repaint
   after DOM mutations. Test caching dimensions via ResizeObserver and
   resolving theme colors only when needed. Measure total layout and paint
   again because delaying layout can move cost elsewhere.
4. **Reduce allocation in planning.** [planHighway](https://github.com/BenGravell/journey/blob/a90f43a/src/features/planner/roadPlanner.js)
   evaluates up to 399 × 51 trajectory points. CPU hot spots included
   scorePath, paved, worldPose and rollout. Test reusable numeric buffers
   and retain all pavement and collision checks. In the CPU trace 14 of 15
   planner calls over 35 ms after warm-up started within 50 ms after major
   GC. None overlapped a recorded GC pause. This suggests testing allocation
   pressure, but the trace does not establish why post-GC calls slowed down.

## Implemented changes

1. Street bounds include the outer stroke. At the start of every Stockholm
   leg, the culled and uncropped renders were pixel-identical in Chromium at
   both 1366 × 850 and 390 × 844.
2. [Playback](https://github.com/BenGravell/journey/blob/a90f43a/src/features/planner/useMissionPlayback.js) uses a worker
   to compute the next two snapshots. It transfers projected coordinates,
   caches Path2D shapes and interpolates camera and traffic poses on display
   frames. The dashboard and candidate sets still update at simulation rate.
   When the queue runs dry, playback holds the last known pose.
3. Worker-owned buffers reuse the local and transformed trajectories.
   Replaying all 4,832 ticks in Node matched every baseline distance to
   0.00001 m with zero collisions. Freeway p95 step time fell from 38.6 to
   22.8 ms in these two runs. Local p95 fell from 11.0 to 9.0 ms.
4. The Costs chart no longer creates SVG tooltips or computes per-dot ranges.
   It retains the dot groups, selected markers and accessible score summary.
   The isolated benchmark renders 80 freeway and 80 local plans three times
   after warm-up. The median of the three median render-plus-layout times
   fell from 8.0 to 5.7 ms on the freeway and 4.1 to 3.1 ms locally. The
   tooltip-free SVG benchmark shared the machine with a separate browser drive. These
   timings exclude paint and should be treated as indicative.
5. The chart now draws candidate groups on a single canvas in the SVG
   coordinate system. Tracks, icons, selected markers and the accessible
   summary stay in SVG. A fresh comparison against the tooltip-free SVG
   version gave median render-plus-layout times of 4.2 → 2.0 ms on the
   freeway and 2.5 → 1.3 ms locally. All 20,090 dot centers and radii
   matched across the 160 benchmark frames. Rasterization can change
   antialiasing at dot edges.

## Reproduction and limits

From `web/`, with Playwright Chromium installed, run

```sh
npm run build -- --minify false
node scripts/profile-stockholm.mjs
node scripts/profile-costs.mjs
```

Set `CHROMIUM_PATH` for a custom executable. Set `PROFILE_SECONDS=22` and
`PROFILE_CPU=1` for a short main-thread attribution run. The Stockholm
profiler writes to `web/.tools/stockholm/`. Worker step durations are
measured in the worker. The script instruments the local production
bundle in memory and uses the mission selector and Play button. Reduced
motion prevents automatic playback before selection. Times exclude initial
page load. The full run used headless Chromium 148.0.7778.96 at 1366 × 850,
DPR 1, on an i5-11300H. Canvas return and animation callbacks are proxies
for presentation. Physical display timing and GPU completion were not measured.

The original run took 485.9 s from first step through final draw for 483.2 s
of simulation. Copying growing logs roughly every ten seconds introduced
large timer outliers, including a 524 ms interval. Treat the full-run tail
as contaminated. The reusable script exports once at the end. Layer probes
were separate temporary browser edits, each using ticks 21–90 of the same
opening drive with controls before and after. Their savings may overlap.
