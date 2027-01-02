# Kinegami

Folding vehicle motion into a compact driving policy.

Kinegami (Kinematic Origami) follows recorded trajectories to see how cars drive, then fits a compact trajectory generation model.

Read the interactive data story at [https://bengravell.github.io/kinegami/](https://bengravell.github.io/kinegami/)

## Journey simulator

The [Journey simulator](https://github.com/BenGravell/journey) ships as a pinned npm dependency. The story uses `journey/motion` for trajectory figures and lazy-loads `journey/viewer` for the Stockholm chapter. The normal setup below includes the atlas. Journey owns the [optional map rebuild tools](https://github.com/BenGravell/journey/blob/main/docs/stockholm-nvdb.md#rebuild). No sibling checkout is needed.

To preview local changes, check out Journey next to Kinegami and set `JOURNEY_LOCAL=1` in `web/.env.local`. Restart Vite or rebuild the story. This overrides the viewer, stylesheet and motion imports for local Vite runs. Remove the setting to test the pinned version again. The lockfile and Pages deployment stay on the pinned version.

From `web/`, run `node scripts/profile-journey.mjs` after building to measure planner time and gaps between canvas redraws. Add `--all` to enable all trajectory layers and the smoothed reference. Pass the published story URL as an argument to measure the deployed version. Set `PLAYWRIGHT_CHANNEL=msedge` to use Edge. Compare results with the same renderer.

To upgrade, replace COMMIT with a full Journey commit SHA and run these commands from `web/`.

```sh
npm install --save-exact journey@https://codeload.github.com/BenGravell/journey/tar.gz/COMMIT
npm test
npm run build
node scripts/check-journey-pages.mjs
```

The last check requires Playwright Chromium. Commit both npm manifests together. Journey's [migration plan](https://github.com/BenGravell/journey/blob/main/docs/migration.md) records the current boundaries and remaining work.

## Run locally

Install [mise](https://mise.jdx.dev/getting-started.html), then run setup from the repository root in PowerShell, Bash, or another supported shell:

```sh
mise trust
mise install
mise run setup
```

Mise manages Node.js, Python, and uv using the versions in `mise.toml`. Setup installs Python dependencies from `uv.lock`, web dependencies from `web/package-lock.json`, and the Git hooks. On Windows, stop any running viewer dev server or preview before setup changes web dependencies: it can keep the Rollup binary locked.

Download the pinned corpus, then build and preview the viewer:

```sh
mise run corpus
mise run build
mise run preview
```

The corpus is downloaded from a versioned GitHub Release into `data/corpus`. The build creates a compact derived path asset; the Parquet files are not published to GitHub Pages.

Use `mise run dev` for the Vite dev server. The pre-commit hook runs formatting, linting and Python analysis for the affected files. The pre-push hook verifies the pinned AV2 corpus and checks the project. It reuses successful Python tests, corpus validation and build checks when their inputs match.

`mise run check` runs the local checks and rebuilds the viewer using the existing corpus. It shares the test cache with pre-push. For web tests alone, use `npm --prefix web run test:cached`. Each test file under `web/src` has its own cache key based on its imports, the Node version, the lockfile and any extra fixtures listed in `web/scripts/cached-tests.js`. Import JSON fixtures directly and list other file reads there.

Use `npm --prefix web test` to run every web test or `mise run ci` to repeat all the Pages checks, including corpus validation and a fresh build. Run `mise tasks ls` to see all tasks.

For browser viewport checks, install Chromium once with `mise run browser-install`, then run `mise run browser-test`. The roster covers small phones through desktop displays, including landscape layouts.

After changing Python dependencies, run `mise exec -- uv lock` and include the updated `uv.lock` in the change. Use `mise exec -- npm --prefix web install` to update the web lockfile after changing `web/package.json`.

For the Python commands below, activate the environment with `source .venv/bin/activate` or, in Git Bash on Windows, `source .venv/Scripts/activate`.

The Python package lives in `src/`. Corpus ingestion and export are grouped in `src/corpus/`, and model fitting and search are in `src/experiments/`. The commands in `scripts/` parse CLI arguments and coordinate calls to those modules.

## Corpus layout

Ingestion crops each scenario to **0.5–10.5 s inclusive**, checks data quality, and retains 101 samples per accepted track at 10 Hz. The bundled corpus uses autonomous vehicle (AV) ego tracks. Non-ego vehicle and bus tracks are available with `--tracks vehicles`.

`data/corpus` contains `catalog.parquet` and one `group-<cluster>.parquet` per browse cluster. The catalog stores the time grid, provenance, model metadata, exemplars, footprint, and each group's coordinate-wise median at each sampled time. The viewer computes one 10 m concave hull from its five-second action rollouts for both 2D and 3D views. Each group has one row per trajectory with its ID, source track, browse cluster, exemplar distance, and samples. Positions are quantized XY pairs. The catalog supplies their scale. Actions contain acceleration and curvature pairs, and velocity samples retain their archived coordinate frame.

Each group starts with a uniformly spaced sample of up to 720 trajectories, followed by the remaining trajectories in their original group order. Python reads the same files.

```python
from pathlib import Path
import pyarrow.parquet as pq

corpus = Path("data/corpus")
catalog = pq.read_table(corpus / "catalog.parquet").to_pylist()[0]
group = pq.read_table(corpus / "group-0.parquet", columns=["trajectory_id", "actions"])
```

## AV2 pipeline

```bash
python -m scripts.stream_av2 --split train --limit-scenarios 1000 --output data/av2-sample
python scripts/fit_av2_exemplars.py data/av2-sample data/av2-model
python -m scripts.build_corpus --pack data/av2-sample data/av2-model/model.json data/av2-corpus
```

PyArrow streams public scenario Parquet objects. Ingestion crops and checks position and velocity samples before normalizing tracks to the origin and initial heading, then reflects paths ending at negative y across the x-axis before writing a NumPy feature store. Velocity and curvature are reflected consistently. Faiss k-means groups the normalized XY paths and the fitter selects one observed exemplar per group. The Python packer writes a Parquet corpus with 101 positions at 5 cm resolution and action samples at 10 Hz. The AV2 workflow and quality criteria are detailed in [data sources](docs/data_sources.md).

Kinematic state is `(x, y, yaw, speed)` and the inferred action is `(acceleration, curvature)`. From smoothed velocity `(ẋ,ẏ)` and acceleration `(ẍ,ÿ)`, `yaw = atan2(ẏ,ẋ)`, `speed = hypot(ẋ,ẏ)`, `acceleration = (ẋẍ+ẏÿ)/speed`, and `curvature = (ẋÿ−ẏẍ)/speed³`. Bundled actions come from seven-sample local quadratic fits to the cropped AV2 velocity vectors stored in the `velocity_xy_mps` column. The fit shifts inward at the boundaries so every derivative uses samples within the crop. See [data sources](docs/data_sources.md) for the file format and offline rebuild.

## Publish a full-data corpus

The [AV2 guide](docs/data_sources.md) gives the commands for refreshing the corpus. Upload the Parquet files to a new GitHub Release and update `scripts/corpus-release.json` with the release tag and SHA-256 checksums. The Pages workflow downloads that pinned release and publishes derived assets at <https://bengravell.github.io/kinegami/>. The optional `--tracks vehicles` scope retains non-ego vehicle and bus actors for later experiments.

AV2 is CC BY-NC-SA 4.0, attributed `© 2021 Argo AI, LLC`. The full-data run reports its actual eligibility count.

## Position fits and planning

**Representing a Trajectory** compares five position samples with cubic, degree-21 and quintic fits to forward and lateral position. The starting position and velocity fix the first two terms on each axis. The quintic fit and the position samples each use 32 bytes.

Run `python -m scripts.export_position_fits` to rebuild `data/models/position-fits.json` from the Parquet corpus and the example drive in `data/models/action-primitives.json`. The reference path integrates the original controls at 10 Hz. The export averages Euclidean position error over 51 frames and measures RMS vehicle-frame jerk for each of the 482,970 windows.

**Writing a Dictionary**, the cover and the Stockholm planner use the same skewed quintic generator. The dictionary stores 12 station offsets, each a pair of speed change and distance residual, plus three lateral skews. The chapter shows paths starting at 10 m/s with five lateral offsets spaced 2 m apart, alongside coverage on held-out drives. The planner also checks cruise, speed-limit and braking candidates against the road and traffic.

The [road-relative terminal-state corpus](docs/data_sources.md#road-relative-terminal-state-corpus) supplies the training windows for `python -m scripts.learn_terminal`. The command fits eight dictionaries with 4 to 64 station offsets and eight independent dictionaries with 1 to 8 lateral skews. It writes the default with 12 offsets and 3 skews to `web/src/features/rollout/terminalStates.json`. The chart compares eight pairings at a fixed 2 m position error limit using `web/src/features/rollout/terminalCoverage.json`. The [dictionaries and Python decoder](web/src/features/rollout/trajectory-dictionaries.zip) support any pairing.

## Offline action experiments

The action experiments use `python -m scripts.search_primitives` for the fitting report and `python -m scripts.build_continuous_speed_bank` for the speed-conditioned dictionaries. The coverage and error exports are available through `scripts.export_rollout_coverage`, `scripts.export_action_error_histogram` and `scripts.export_trajectory_errors`.

The Python-to-viewer file formats and shared numerical behavior are described in [the data contract](docs/data_contract.md).

## Credits

The recorded driving data come from [Argoverse 2 Motion Forecasting](https://www.argoverse.org/av2.html) (AV2).

Story references include
- [Data storytelling](https://www.databricks.com/blog/what-is-data-storytelling)
- [The anatomy of a data story](https://www.lightsondata.com/data-story-anatomy/)
- [Midnight Eye’s interview with Hayao Miyazaki](https://old.midnighteye.com/interviews/hayao_miyazaki.shtml)
- 
