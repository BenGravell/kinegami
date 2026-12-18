# Kinegami: Folding vehicle motion into a compact driving policy

Kinegami (Kinematic Origami) follows recorded trajectories to see how cars drive, then fits a compact trajectory generation model.

Read the interactive data story at [https://bengravell.github.io/kinegami/](https://bengravell.github.io/kinegami/)

## Run locally

Install [Task](https://taskfile.dev/docs/installation) and [uv](https://docs.astral.sh/uv/getting-started/installation/) and make them available on your `PATH`. Run setup from the repository root in Bash. On Windows, use Git Bash for this step.

On Windows, stop any running viewer dev server or preview before setup changes web dependencies: a running viewer can keep the Rollup binary locked while npm replaces it.

```bash
task setup
```

Setup uses Python 3.12 from `.python-version`, installs Python dependencies from `uv.lock` and web dependencies from `web/package-lock.json`, and installs the Git hooks. It downloads Node.js into `.tools/` if a suitable `node` and `npm` are missing.

Download the pinned corpus, then build and preview the viewer. These tasks also work from PowerShell.

```bash
task corpus
task build
task preview
```

The corpus is downloaded from a versioned GitHub Release into `data/corpus`. The build creates a compact derived path asset; the Parquet files are not published to GitHub Pages.

Use `task dev` for the Vite dev server and `task check` for Ruff, Black, Python tests, ESLint, Prettier, web tests, and the Vite build. The pre-push hook and Pages workflow use the same check runner and also download and validate the pinned AV2 corpus. Run `task --list` to see the available commands.

For the cover's browser viewport checks, install Chromium once with `uv run --locked python scripts/web_npm.py exec -- playwright install chromium`, then run `uv run --locked python scripts/web_npm.py run test:browser`. The roster covers small phones through desktop displays, including landscape layouts.

After changing Python dependencies, run `uv lock` and include the updated `uv.lock` in the change. Use `npm install` in `web/` to update the web lockfile after changing `web/package.json`.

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

## Action primitives

Open the **Action polynomials** chapter to inspect held-out acceleration and curvature traces alongside their cubic fits. Rerun the fit with `python -m scripts.search_primitives`. Use `--frames`, `--limit`, and `--seed` to control the experiment. The bundled report is `data/models/action-primitives.json`.

The default fit uses 51-sample, five-second windows from up to 8,192 AV2 ego tracks, split into training, validation, and test sets. The planner vector is `[u0, u1, u2, u3, v0, v1, v2, v3]`, with four ascending Legendre coefficients each for acceleration and curvature. Both cubics have zero offset and use their training channel scale. Zero coefficients give straight, constant-speed motion.

The report includes errors in native units and gaps between midpoint kinematic rollouts. The chapter uses the same rollout comparison. Both rollouts start at the same pose and use the speed estimated from the first two observed positions. The reference integrates the recorded actions. These metrics measure compression fidelity. Planning feasibility, vehicle limits, and timing on the target hardware require separate evaluation.

A planner can load the shared decoder once and generate action samples with one small matrix multiplication. Coefficients are the only per-primitive parameters. Initial pose, speed, and sample rate belong to the rollout.

```python
import json
from pathlib import Path
import numpy as np
from src.primitives import ActionBasis, rollout

report = json.loads(Path("data/models/action-primitives.json").read_text())
best = report["candidates"][report["selected_index"]]
basis = ActionBasis.from_record(report["banks"][best["family"]], best["dimensions"])
z = np.asarray(best["coefficients"][0])  # First held-out viewer example
actions = basis.decode(z)                 # (samples, acceleration and curvature)
path_xy = rollout(actions, report["examples"][0]["speed"], report["sample_rate"])
```

### Continuous speed coverage

The **Motion planning** chapter uses the continuous-speed dictionaries. Change the starting speed to see how individual candidates respond, or switch between independently fitted batch sizes. The viewer reports coverage on the fitted corpus and offers a ZIP containing individual JSON dictionaries, shared schema and diagnostics, and a standalone NumPy decoder.

[`data/models/continuous-speed-bank.json`](data/models/continuous-speed-bank.json) stores a coefficient dictionary per batch size and a shared decoder. For each recorded window, the fitter aligns its XY positions to the starting direction and subtracts the zero-action rollout at its initial speed. Faiss k-means clusters those XY residuals independently for each dictionary size. The fitter restores forward motion at each cluster's mean starting speed, differentiates the centroid path to obtain acceleration and curvature, and fits a cubic to each action sequence. It stores curvature at the median corpus speed and orients each candidate rollout to end on the left at that speed.

The model applies inverse-square speed scaling to all four curvature coefficients, then softly limits an upper bound on each candidate's absolute curvature derived from its Legendre coefficients to the 99th percentile of recorded window peaks in the lowest initial-speed quartile. This preserves the cubic profile and approaches the limit smoothly at low speeds. The 1 m/s speed floor keeps the gain finite at rest.

The dictionary fits six overlapping five-second windows per eligible ten-second trajectory, starting at 0, 1, 2, 3, 4, and 5 seconds relative to the trajectory start. At 10 Hz each window contains 51 samples. When a window's action rollout ends to the right of its starting direction, the fitter reflects its curvature and recorded positions together. Coverage evaluates each window at its own recorded starting speed. A window is covered if a candidate's Euclidean position error is less than 2 m at every sample. There is no terminal-speed requirement.

```python
import json
from pathlib import Path

from src.primitives import ActionBasis, continuous_speed_coefficients, rollout

bank = json.loads(Path("data/models/continuous-speed-bank.json").read_text())
coefficients = continuous_speed_coefficients(bank, initial_speed=8.0, size=32)
actions = ActionBasis.from_record(bank["decoder"], 8).decode(coefficients)
paths = rollout(actions, initial_speed=8.0, sample_rate=bank["sample_rate_hz"])
```

After running `task setup`, rebuild the dictionary from the Parquet corpus.

```sh
python -m scripts.build_continuous_speed_bank
python -m scripts.export_rollout_coverage
python -m scripts.export_action_error_histogram
python -m scripts.export_trajectory_errors
```

The trajectory error export writes `data/models/trajectory-errors.json` for the representation and action-fit charts. It averages Euclidean position error in metres over the 51 frames of each window, then weights all 482,970 windows equally. The reference is a replay of the original controls. All methods share the known initial state.

The coverage export replays the entire fitted corpus and verifies the match counts for every batch size and starting-speed band. It renders all endpoints to images for the interactive plot.

The Python-to-viewer file formats and shared numerical behavior are described in [the data contract](docs/data_contract.md).

## Credits

The recorded driving data come from [Argoverse 2 Motion Forecasting](https://www.argoverse.org/av2.html) (AV2).

Story references include
- [Data storytelling](https://www.databricks.com/blog/what-is-data-storytelling)
- [The anatomy of a data story](https://www.lightsondata.com/data-story-anatomy/)
- [Midnight Eye’s interview with Hayao Miyazaki](https://old.midnighteye.com/interviews/hayao_miyazaki.shtml)
- 