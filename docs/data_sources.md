# Argoverse 2 Motion Forecasting source

The primary corpus uses the [AV2 Motion Forecasting dataset](https://www.argoverse.org/av2.html): 250,000 eleven-second scenarios sampled at 10 Hz. The public unsigned S3 source is `s3://argoverse/datasets/av2/motion-forecasting/` in `us-east-1`. PyArrow decodes one scenario per fetched Parquet file, and NumPy processes batches of windows. Only the derived feature store and packed viewer corpus are written to disk.

The default `av` scope includes only the autonomous ego vehicle. The optional `vehicles` scope also includes other vehicle and bus tracks. The pipeline produces at most one window per track.

## Ingestion quality assurance

Ingestion first crops positions and source velocities to **0.5–10.5 s inclusive** in scenario time. Each accepted track must have exactly one observation at each of the 101 grid points. The crop excludes the largest source velocity discontinuities near the scenario boundaries. AV2 positions also have a documented speed distortion near the boundaries, so the pipeline estimates actions from the source velocities. [Li et al., *Transportation Research Part C* (2024)](https://repository.tudelft.nl/record/uuid%3A031c99df-96e2-4872-99e6-c9ccae1a449f)

The quality check rejects the whole track if positions or velocities are non-finite, any velocity is zero-filled, or a position step exceeds 7 m per 0.1 s. A seven-sample quadratic fit uses centered windows where possible and shifts the window inward at the two boundaries. Tracks are also rejected if fitted speed falls below 1 m/s, an action is non-finite, or absolute fitted longitudinal acceleration or the magnitude of an adjacent velocity change divided by 0.1 s exceeds 10 m/s². The velocity step check catches spikes that smoothing could suppress. These checks run before feature construction or clustering.

After translating and rotating each path to its initial heading, ingestion reflects it across the x-axis if its final y is negative. Paths ending on the axis are unchanged. Velocity vectors are reflected consistently, reversing curvature while preserving speed and longitudinal acceleration.

## Stream, fit, and pack

From the repository root, install the Python `corpus` and `cluster` extras and run the pipeline.

```bash
uv sync --locked --extra corpus --extra cluster --inexact
source .venv/bin/activate
python -m scripts.stream_av2 --split train --all --save-slice-map --output data/av2-train
python scripts/fit_av2_exemplars.py data/av2-train data/av2-model
python -m scripts.build_corpus --pack data/av2-train data/av2-model/model.json data/av2-corpus
python scripts/check_av2_corpus.py data/av2-corpus --require-source-velocity
```

For a bounded trial, replace `--all` with `--limit-scenarios 1000`. Extraction writes `positions.f32`, `features.f32`, `velocity.f32`, `index.csv`, `store.json`, and `source.json` without retaining the raw archive. Pack into a fresh directory. Packing assigns each window to an observed exemplar, writes the source index, positions, actions, and archived velocity vectors together in Parquet, one file per browse cluster. The feature store can be discarded after verification and publication. Each extracted path uses 808 bytes each for positions and velocities and 1,020 bytes for features, plus metadata and staging overhead. Plan for S3 transfer, CPU time, and disk space on a worker near `us-east-1` for the full split.

Faiss k-means fits all 101 x/y pairs in meters and assigns each trajectory to its nearest centroid. The fitter defaults to six groups, 25 iterations, three restarts, and seed 42. Use `--clusters` to change the number of groups. It records the assignments in `model.json` and the fit settings and group sizes in `model-meta.json`. Each group uses the observed member closest to its mean XY path as its exemplar.

The checked-in corpus at `data/corpus` uses the 80,495 trajectories retained from the earlier AV2 training-split ego extraction. The ingestion checks rejected 98 of the 80,593 archived trajectories. Of those, 75 exceeded the adjacent-frame acceleration limit and 23 fell below the fitted speed floor. The retained quantized paths were reflected and grouped into six browse clusters. A fresh stream applies the current checks directly to the source tracks and can produce a different selection. [Original extraction run](https://github.com/BenGravell/kinegami/actions/runs/46116610225)

The Parquet catalog records `timeStart: 0.5` and a 10 Hz sample rate. Each position, velocity, acceleration, and curvature series has 101 samples. The Pages build validates and serves the same Parquet files used by local analyses.

The `velocity_xy_mps` column stores 101 interleaved float32 XY pairs per trajectory. For newly ingested reflected paths, source-frame vectors are reflected about the initial heading. The checked-in corpus was built from quantized paths whose original headings were unavailable, so its vectors were reflected about the source-frame x-axis. In that corpus, use velocity magnitudes or derived actions for comparisons with the normalized paths.

For larger non-ego corpora, publish the packed Parquet directory to an object store or CDN with HTTP byte-range support, configure `VITE_CORPUS_BASE_URL` at build time, and allow the Pages origin with CORS. Publish the group files before the catalog. Check asset size and browser memory use before publishing expanded actor scopes.

Packing new corpora stages typed batches in a temporary Parquet file. It then writes the final group files in batches, with the browse sample at the front of each group. Positions retain their 5 cm quantization.

The group files record scenario, track, and start time alongside each trajectory. `--save-slice-map` retains the maintainers' [scenario-to-source-slice mapping](https://argoverse.s3.amazonaws.com/datasets/av2/motion-forecasting/av2_mf_train_scenario_to_slice.csv). Group source slices for train/test evaluation when possible. That map does not identify complete acquisition logs, so it does not prove log-independent validation. `--start-after` can partition S3 keys into distinct extraction jobs, but the current fitter accepts one store; combine stores with a validated merger or process the full split as one stream before claiming a full-data fit.

AV2 is licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Attribute `© 2021 Argo AI, LLC` and preserve the noncommercial, share-alike conditions for derived data.
