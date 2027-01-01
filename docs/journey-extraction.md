# Journey as a standalone driving simulator

Proposal based on Kinegami at `204f907`. Package names below are illustrative.

## Migration log

The [Journey repository](https://github.com/BenGravell/journey) was initialized separately. The first local extraction keeps both projects runnable during the transition.

- [x] Copy the simulator, guide, workers, Pixi map, atlas and tests into the Journey checkout. Preserve the original implementation at Kinegami commit 204f907.
- [x] Add a standalone React host and source entry points for the viewer, headless expert simulation and motion library. Use theme font fallbacks so the new app does not load Kinegami font files.
- [x] Capture reference observations at ticks 1 and 12 on Stockholm legs 0 and 2, seed 23. Exercise the production build at a nested URL in Chromium.
- [ ] Extend the reference traces to reroutes, emergency driving and the full default drive. The original ambulance test at mission.test.js line 403 fails in Kinegami because traffic does not stop simultaneously. Journey checks the individual stops and subsequent resumption without changing simulation code.
- [x] Pin Journey 0.1.0 at commit a90f43a through its public source archive and npm integrity lock. The first production build has a 5.36 MB entry script and 4.42 MB and 4.39 MB worker scripts before compression. Investigate duplicate map data before distributing. Keep motion imports free of the atlas.
- [x] Switch Kinegami to the package and remove its planner tree. The story imports Journey’s stylesheet from the installed archive and keeps chapter layout overrides. Vite processes worker URLs and tile globs directly. Exclude Journey from development prebundling and include Pixi for CommonJS compatibility. No separate asset plugin was needed.
- [x] Export the training fixture to `web/src/features/rollout/terminalStates.json`. The story unit test compares it with Journey’s bundled dictionary. A changed fixture needs a corresponding Journey update.
- [ ] Move the optional map builders out of Kinegami. For now the maintainers’ rebuild scripts target a sibling Journey checkout. Publish a CSS export so the story can drop its relative stylesheet path. Consider splitting the large archive if install time becomes a problem.
- [ ] Expose external policy control, replay and a Gymnasium prototype. Benchmark before selecting a native implementation.

## Original design and future work

Create one Journey repository with a playable standalone app, an embeddable viewer and a headless simulation library. Keep Kinegami as a consumer of pinned releases. Start by moving the working JavaScript and adding TypeScript at public boundaries. Keep React, Vite and the Pixi renderer. Give Python users a Gymnasium interface. If native training performance becomes a priority, target one Rust implementation built for both Python and the browser.

The first useful test of independence is whether someone can run a seeded drive, choose the next action and replay the result in the viewer without cloning Kinegami or downloading the story corpus.

## What goes where

| Owner | Contents | Boundary |
| --- | --- | --- |
| Kinegami | Chapters, narration, autoplay, fit and corpus figures, learning experiments | Pins Journey releases. Owns when the chapter runs and resets. |
| Journey motion library | Quintic axes, Frenet projection, learned trajectories, vehicle dimensions, sampling constants and dictionary reader | Small, synchronous imports for the cover, Frenet and dictionary figures. No React, workers, city data or engine startup. |
| Journey simulation | Fixed clock, seeded actors, route state, vehicle motion, contacts and events | Takes scenario data and a chosen action. No drawing or wall clock. |
| Journey expert | Candidate generation, scoring, emergency behavior and optional diagnostics | A policy that can drive, teach or be replaced. |
| Journey Stockholm pack | Map builders, road graph, corners, default itinerary, surface data and optional scenery | Version logical roads separately from appearance. Include source credits, provenance and checksums. |
| Journey viewer and app | Route editor, workers, playback, camera, inspector, sound and scoped styles | Same viewer in both hosts. Standalone app owns its own navigation and scenario controls. |
| Journey Python | Gymnasium tasks, observations, rewards, vector adapter and evaluation | Imports no UI. Depends on a compatible simulation build and scenario. |

These are module boundaries. Initially publish just a lightweight motion package and a viewer distribution, plus the headless entry point for developers. Keep internal packages in one workspace and release compatible versions together.

### Dependencies at the original revision

- [App.jsx](../web/src/App.jsx) already lazy-loads the viewer. [CoverTrajectories](../web/src/features/story/CoverTrajectories.jsx), [coverRoad](../web/src/features/story/coverRoad.js), [FrenetFigure](../web/src/features/story/FrenetFigure.jsx) and [RolloutDictionary](../web/src/features/rollout/RolloutDictionary.jsx) also import planner internals. Redirect those to explicit motion exports. Keep purely decorative cover styles locally.
- [mission.js](https://github.com/BenGravell/journey/blob/a90f43a/src/features/planner/mission.js) constructs Stockholm at import time. Make scenario loading explicit. Move physical dimensions out of visualization. Audit the shared rollout, drawing helpers, gauge, theme and global CSS before deleting local files.
- [learn_terminal.py](../scripts/learn_terminal.py) writes into the planner tree. Keep learning in Kinegami and export a versioned dictionary fixture. Journey can adopt that artifact in a release. Pin its digest for both the figures and the expert. Update [the test](../tests/test_terminal.py), pre-push checks and experiment scripts to use declared inputs. Move the Stockholm builders with their data and replace hardcoded output paths.

## Keep Pages static

Preserve the current component contract. With a default React export the only chapter code change should be the import.

```jsx
const HighwayPlanner = lazy(() => import('@journey/viewer'))

<HighwayPlanner
  key={playbackRun}
  running={playing && !showHighwayAbout}
  guideTitle={showHighwayAbout ? chapter.title : null}
  onCloseGuide={() => setShowHighwayAbout(false)}
/>
```

Use React as a peer dependency. Scope viewer CSS and let the host supply theme tokens. Unmount stops both workers, animation, audio and event listeners. Keep guide prose replaceable by the host if the two editions diverge.

The [current Vite build](../web/vite.config.js) uses a relative base, disables publicDir and collects emitted assets for the [service worker](../web/src/serviceWorker.js). A separate copy after build would miss that inventory. The atlas alone contains 603 files totaling 206,618,682 bytes on disk, about 197 MiB. This is not initial network traffic.

Have Journey build workers and a URL manifest in its own CI. Provide one Vite plugin alongside the viewer to serve the pinned pack in development and emit it under assets/ before cache inventory in production. Resolve worker and tile URLs relative to the emitted manifest. Keep content hashes and the numbered tile naming convention used for cache eviction. Fetch visible scenery on demand. Verify [Vite worker handling](https://vite.dev/guide/features.html#web-workers) against a packed release, including development dependency optimization. Avoid requiring the host to transform dependency-internal glob imports.

Use an immutable release archive with a verified digest for large scenery. Cache it by digest in CI. The story deploy still uploads just web/dist through [Pages](../.github/workflows/pages.yml). A story build needs no sibling checkout, live simulator service, Rust toolchain or floating latest URL. A release upgrade is a dependency and asset lock change. Keep the prior lock for rollback.

If independent hosting later becomes essential, a versioned iframe can isolate CSS and build systems. It adds a message protocol for readiness, pause, reset and guide events, plus focus, fullscreen and cache handling. A custom element is useful if a second non-React host appears. Neither is needed for the current host.

## Make the expert optional

[stepHighway](https://github.com/BenGravell/journey/blob/a90f43a/src/features/planner/roadPlanner.js#L911) calls planHighway and applies sample 1 of the winner, including its world pose, heading, speed and quintic state. Sending back the reported acceleration alone would lose information. [mission.worker.js](https://github.com/BenGravell/journey/blob/a90f43a/src/features/planner/mission.worker.js) also advances on initialization and assigns actor IDs. Move stable IDs into the simulation and expose tick zero on reset. Keep the existing first-frame convention in the viewer adapter.

1. Prepare the tick once, including actor spawning and junction updates. Preserve current ordering. Expose only observable state to the agent.
2. Let the expert or an external policy select a motion primitive. Initially use the existing candidate generator with stable semantic IDs and a validity mask. Include special maneuvers and a defined fallback. Never use the rank after scoring as the action ID. Check that the expert winner can be represented across all supported scenarios.
3. Advance the selected motion by 0.1 seconds, update traffic, check collisions and emit events. Skip expert scoring and visualization payloads when training. Keep prediction data needed for dynamics separate from optional overlays.
4. Record scenario and dictionary hashes, engine version, seed, action stream and periodic state checkpoints. The viewer can then show a failed episode, compare the expert on the same seed and inspect the first disagreement. For durable playback across engine changes, save poses as well.

### First Gymnasium task

Start with a single ego car and scripted traffic. A fixed-size observation can contain ego speed and lateral error, sampled route curvature and limits, nearby actors in ego coordinates with presence masks, and a primitive mask. Document units, ordering, clipping, invalid actions and tie-breaking. Exclude future scripted behavior and expert scores. For a separate continuous-control task, define and validate a vehicle integrator first.

Use seeded reset and the [Gymnasium step contract](https://gymnasium.farama.org/api/env/). End on arrival or collision, truncate at a time limit and report the reason. Start with route progress, arrival and collision terms. Report success, collisions by type, comfort and time independently of reward. Evaluate on held-out routes and traffic seeds. Keep rewards out of the engine.

For a prototype, one persistent Node process can serve a batch of environments over local pipes. Measure serialization and startup separately. For public Python distribution prefer wheels with no Node dependency. Use contiguous arrays, one call per batch, shared read-only maps and independent random streams. Specify [vector reset behavior](https://gymnasium.farama.org/api/vector/) and test terminal observations.

## Language choices

| Approach | What it buys | What would justify it |
| --- | --- | --- |
| JavaScript with incremental TypeScript | Preserves current behavior and web tooling. Typed actions, snapshots and manifests can land first. | Default extraction. Node is an extra runtime for Python users. |
| Rust core, TypeScript viewer, Python tasks | One transition implementation via [wasm-bindgen](https://github.com/wasm-bindgen/wasm-bindgen) and PyO3 with [maturin](https://www.maturin.rs/). [Rapier](https://github.com/dimforge/rapier) illustrates separating Rust simulation from TypeScript bindings. | Choose for self-contained wheels or measured CPU bottlenecks. Budget for wheel CI, Wasm startup and numerical parity. Keep one world inside the worker and cross the boundary once per tick. |
| Python and JAX | [Waymax](https://github.com/waymo-research/waymax) is a useful model for array-based driving research. | Choose if accelerator training dominates and a replay-only browser or a second implementation is acceptable. |
| C++ and GPU simulation | [GPUDrive](https://github.com/Emerge-Lab/gpudrive) demonstrates parallel multi-agent worlds with Madrona. | Consider for large-scale multi-agent workloads. A GPU-specific backend adds substantial work to keep interactive Pages behavior aligned. |

Avoid maintaining two production implementations of the same dynamics. If moving to Rust, compare against frozen JS traces, port one complete scenario through both bindings and retire the old path after parity. Keep small story math imports synchronous.

## Evidence and rollout

Local Node v24.22.3, two sequential runs in one process, seed 23, Stockholm leg 0. Each timed 500 calls to stepMission after initialization with expert planning and no rendering. They took 18.775 and 17.552 seconds, or 26.6 and 28.5 ticks/s. Both ended at 798.9977145083391 m after 50 simulated seconds with no collision at the final tick. This short sample establishes neither full trajectory equality nor RL throughput.

1. **Freeze behavior in place.** Capture tick-zero and per-tick traces for the default drive, reroutes, emergency mode and collision cases. Use the [historical playback profile](stockholm-playback.md) as context. Require matching event order and action choices, with explicit tolerances for pose and speed.
2. **Prove the package boundary.** Install packed artifacts into a clean story checkout. Test under a nested Pages path, with no atlas traffic on opening chapters. Check both workers, mobile input, guide pause, restart, route edits, cache upgrade and rollback. Then transfer ownership to the new repository.
3. **Prove external control.** Replay expert actions through the public API, run Gymnasium's environment checker and play back one failed policy episode in the standalone viewer. Verify interleaved environments cannot influence one another.
4. **Decide on native work.** Compare expert, unscored primitive selection and agent stepping at batches of 1, 16 and 128. Report steps/s, memory, reset latency and time in Python transport. For example, 10 million transitions in one hour requires about 2,778 aggregate steps/s before learner overhead. Set the actual training budget before funding a port.

## Phase 2 verification

The pinned archive matched all 650 original planner files apart from the corrected ambulance test. A clean offline npm install using the populated cache and a production build with only the story inputs produced the same index and service worker hashes as the working checkout. The Pages check verified the cover, map, guide, both cached workers and an offline restart at /kinegami/. All 37 affected browser tests, 34 story unit tests and 12 focused Python tests passed. See the [upgrade instructions](../README.md#journey-simulator).
