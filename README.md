# Trajalyzer · From observed paths to cubic actions

The car slows. Where will it go next? Trajalyzer follows recorded drives to see how cars slow and turn, then fits five seconds of motion with eight numbers. The drives come from [Argoverse 2 Motion Forecasting](https://www.argoverse.org/av2.html) (AV2).

[Read the interactive story](https://bengravell.github.io/trajalyzer/)

1. **Dataset and paths.** Watch a sample of recorded drives split into 12 groups. Compare the shapes on the same grid, then follow the drives from their shared start in 3D. The gray outline encloses all 80,495 accepted paths.
2. **Action profiles.** Watch the sampling rate change across the position, acceleration, and curvature plots for the first five seconds of each drive. At 10 Hz, five seconds spans 50 intervals of 100 ms each. Neighboring samples often look alike, which motivates fitting a curve with fewer coefficients.
3. **Cubic actions.** Four coefficients shape the acceleration curve, and four shape the curvature curve. Compare the curves with actions inferred from drives held out of training. Look for changes the fit smooths over.
4. **Motion planning.** Change the starting speed or add candidate paths to see how much of the fitted corpus each batch reproduces.

Story references include [Data storytelling](https://www.databricks.com/blog/what-is-data-storytelling), [The anatomy of a data story](https://www.lightsondata.com/data-story-anatomy/), and [Midnight Eye’s interview with Hayao Miyazaki](https://old.midnighteye.com/interviews/hayao_miyazaki.shtml).

## Run locally

With `uv` on your `PATH`, run setup from the repository root in Bash. On Windows, use Git Bash. Setup uses `uv` to create `.venv` and install the Python dependencies, installs the web dependencies and Git hooks, and downloads Node.js into `.tools/` if a suitable `node` and `npm` are missing. npm uses `web/package-lock.json` when it matches `package.json` and updates it when the manifest changes.

On Windows, stop any running viewer dev server or preview before setup changes web dependencies: a running viewer can keep the Rollup binary locked while npm replaces it.

```bash
bash scripts/setup.sh
```

Run the command printed by setup to add its local Node.js to your shell’s `PATH` if needed. Download the pinned corpus, then build and preview the viewer.

```bash
python scripts/download_corpus.py
npm --prefix web run build
npm --prefix web run preview
```

The corpus is downloaded from a versioned GitHub Release into `data/corpus`. The build creates a compact derived path asset; the Parquet files are not published to GitHub Pages.

Activate the Python environment with `source .venv/bin/activate` or, in Git Bash on Windows, `source .venv/Scripts/activate`. `./scripts/check.sh` runs Ruff, Black, Python tests, ESLint, Prettier, and the Vite build. The Pages workflow also validates the downloaded AV2 corpus before deployment.

The Python package lives in `src/`. Corpus ingestion and export are grouped in `src/corpus/`, and model fitting and search are in `src/experiments/`. The commands in `scripts/` parse CLI arguments and coordinate calls to those modules.

## Corpus layout

Ingestion crops each scenario to **0.5–10.5 s inclusive**, checks data quality, and retains 101 samples per accepted track at 10 Hz. The bundled corpus uses autonomous vehicle (AV) ego tracks. Non-ego vehicle and bus tracks are available with `--tracks vehicles`.

`data/corpus` contains `catalog.parquet` and one `group-<cluster>.parquet` per browse cluster. The catalog stores the time grid, provenance, model metadata, exemplars, footprint, and each group's coordinate-wise median at each sampled time. The viewer computes one 20 m concave hull from its five-second action rollouts for both 2D and 3D views. Each group has one row per trajectory with its ID, source track, browse cluster, exemplar distance, and samples. Positions are quantized XY pairs. The catalog supplies their scale. Actions contain acceleration and curvature pairs, and velocity samples retain their archived coordinate frame.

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

The [AV2 guide](docs/data_sources.md) gives the commands for refreshing the corpus. Upload the Parquet files to a new GitHub Release and update `scripts/corpus-release.json` with the release tag and SHA-256 checksums. The Pages workflow downloads that pinned release and publishes derived assets at <https://bengravell.github.io/trajalyzer/>. The optional `--tracks vehicles` scope retains non-ego vehicle and bus actors for later experiments.

AV2 is CC BY-NC-SA 4.0, attributed `© 2021 Argo AI, LLC`. The full-data run reports its actual eligibility count.

## Action primitives

Open the **Cubic actions** chapter to inspect held-out acceleration and curvature traces alongside their cubic fits. Rerun the fit with `python -m scripts.search_primitives`. Use `--frames`, `--limit`, and `--seed` to control the experiment. The bundled report is `data/models/action-primitives.json`.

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

The **Motion planning** chapter uses the continuous-speed dictionaries. Change the starting speed to see how individual candidates respond, or switch between independently fitted batch sizes. The viewer reports coverage on the fitted corpus and offers the dictionaries as a JSON download.

[`data/models/continuous-speed-bank.json`](data/models/continuous-speed-bank.json) stores a coefficient dictionary per batch size and a shared decoder. For each recorded window, the fitter aligns its XY positions to the starting direction and subtracts the zero-action rollout at its initial speed. Faiss k-means clusters those XY residuals independently for each dictionary size. The fitter restores forward motion at each cluster's mean starting speed, differentiates the centroid path to obtain acceleration and curvature, and fits a cubic to each action sequence. It stores curvature at the median corpus speed and orients each candidate rollout to end on the left at that speed.

The model scales all four curvature coefficients by `(reference_speed / max(starting_speed, 1 m/s))²`. This leaves acceleration and the relative shape of each curvature profile intact. The 1 m/s floor keeps the gain finite at rest.

The dictionary fits two consecutive five-second windows per eligible corpus trajectory, covering 0–5 s and 5–10 s. At 10 Hz each window contains 51 samples, with the 5 s sample shared between them. Each window is mirrored independently when its action rollout ends to the right of its starting direction; its curvature and recorded positions are reflected together. Coverage uses both windows at their own recorded starting speeds. A window is covered if a candidate's Euclidean position error is less than 2 m at every sample. There is no terminal-speed requirement.

```python
import json
from pathlib import Path

from src.primitives import ActionBasis, continuous_speed_coefficients, rollout

bank = json.loads(Path("data/models/continuous-speed-bank.json").read_text())
coefficients = continuous_speed_coefficients(bank, initial_speed=8.0, size=32)
actions = ActionBasis.from_record(bank["decoder"], 8).decode(coefficients)
paths = rollout(actions, initial_speed=8.0, sample_rate=bank["sample_rate_hz"])
```

Install the dictionary dependencies and rebuild from the Parquet corpus.

```sh
python -m pip install -e ".[dictionary]"
python -m scripts.build_continuous_speed_bank
python -m scripts.export_rollout_coverage
```

The coverage export replays the entire fitted corpus and verifies the match counts for every batch size and starting-speed band. It saves up to 2,000 endpoints for the interactive plot.

The Python-to-viewer file formats and shared numerical behavior are described in [the data contract](docs/data_contract.md).
