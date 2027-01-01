# Road-relative trajectory dictionaries

Choose a station model and a lateral model independently. Any of the eight station dictionaries can be combined with any of the eight lateral dictionaries. The planner uses 12 station offsets and 3 lateral skews.

| Files | Learned from | Parameters |
| --- | --- | --- |
| `station/dictionary-N.json` | 365,147 training windows | N station offsets, each a pair of speed change (m/s) and distance residual (m) |
| `lateral/dictionary-K.json` | 5,485 training lane changes | K dimensionless lateral skews that control the timing of a shift |

## Decode and combine

Extract the ZIP and install NumPy with `python -m pip install numpy`. Run this example from the extracted directory.

```python
from trajectory_decoder import (
    load_station, load_lateral, decode_station, decode_lateral,
    compose_trajectories, decode_trajectories,
)

station_offsets = load_station(12)
lateral_skews = load_lateral(5)
s = decode_station(station_offsets, initial_speed=12)  # (12, 51)
d = decode_lateral(lateral_skews, displacement=3.4)   # (5, 51)
left = compose_trajectories(s, d)                     # (60, 51, 2)
right = compose_trajectories(s, -d)                   # same station curves, opposite shift

# The convenience function decodes both models and combines them.
default = decode_trajectories(station_offsets, 12, load_lateral(3))  # (36, 51, 2)
keeping = decode_trajectories(station_offsets, 12)                   # (12, 51, 2)
```

The last axis contains station relative to the start, s, and lateral offset, d, in metres. Positive d points left. Both coordinates start at zero and are sampled at 10 Hz from 0 to 5 seconds inclusive. For station offset i and lateral skew j, the combined path is at index `i * K + j`. Omitting lateral skews gives one lane-keeping path per station offset.

## How the models are learned

**Station offsets.** K-means compares quintic station and speed curves after removing constant-speed motion. At each sample the squared distance is Δs² + (3T²/20) Δv², where Δs and Δv are differences between curves and T is the horizon in seconds. This weight gives position and speed equal integrated contributions for a constant acceleration difference. At five seconds the speed scale is about 1.94 s. Each dictionary size is fitted separately.

With starting speed v, the final speed is v plus the learned change. The final station is five times the mean of the two speeds plus the residual. The quintic has zero acceleration at both ends. The default decoder reproduces the curves used for coverage. Set `clamp_speed=True` to floor terminal speed at zero as the planner does. The decoder returns all curves before vehicle, road and traffic checks.

**Lateral skews.** Each shift is fitted independently to estimate its skew. Positive skew advances the shift and negative skew delays it. The lateral quintic starts and ends with zero velocity and acceleration. The requested displacement sets its amplitude. For K lateral skews we use quantiles i/(K + 1) for i = 1 through K of the fitted training skews. The model with three skews uses the lower quartile, zero and upper quartile. The additional `lateral/kmeans-3.json` contains three skews learned by clustering lateral curves. Pass its JSON array to `decode_lateral` in place of the quantile skews.

## Coverage

`schema.json` lists the two model families, sizes, units and sampling grid. `metadata.json` contains training counts and held-out matches. The chart pairs 4, 8, 12, 16, 24, 32, 48 and 64 station offsets with 1 through 8 lateral skews in order. These eight comparisons use the same 90,230 held-out windows. The example with 12 station offsets and 5 lateral skews illustrates a combination outside the chart.

A match requires a single candidate less than 2 m from the recorded position at all 51 samples. Lane keeping tests N station curves with zero lateral offset. Lane changes test N × K candidates with a 3.4 m shift in the recorded direction.

Derived from the Argoverse 2 Motion Forecasting training split, © 2021 Argo AI, LLC, under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). The dictionaries contain learned parameters and the metadata contains aggregate counts.
