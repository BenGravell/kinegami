# Continuous-speed trajectory bank

`continuous-speed-bank.json` is a library of candidate **actions**, not a list of positions. Select a dictionary size, condition each coefficient vector on the vehicle's initial speed, decode acceleration and curvature over time, and integrate them to obtain candidate trajectories. The bank is fitted from driving data; candidates are proposals for a planner, not guarantees of feasibility or collision-free motion.

## Payload

- `version` identifies the format; this document describes version 11. `fitter` and `kmeans` describe the fitting method, iterations, restarts, features and number of fit windows. Each dictionary size is fitted independently.
- `levels` lists available dictionary sizes. `recommended_size` is a suggested starting size. `coefficients_by_size` maps each size (a JSON string key) to that many eight-number rows. Row indices do not identify corresponding candidates across sizes.
- `coefficient_order` names the row entries: `[u0, u1, u2, u3, v0, v1, v2, v3]`. The first four control longitudinal acceleration; the last four control curvature. They are coefficients of scaled cubic Legendre action profiles, not positions, steering angles, or raw polynomial coefficients. Use the supplied decoder rather than evaluating them as ordinary powers of time.
- `decoder.offset` has `frames` pairs `[acceleration, curvature]`. `decoder.modes` has eight arrays, each with `2 * frames` interleaved values: acceleration at index `2*t`, curvature at `2*t+1`. At sample `t`, add each conditioned coefficient times its mode to the offset. Acceleration is in m/s² and curvature in 1/m. `decoder.scale` records the training channel scales already incorporated into the modes; do not multiply by it again.
- `frames` and `sample_rate_hz` define the sample grid: `t / sample_rate_hz` seconds, for `t = 0 ... frames-1`. The current 51 samples at 10 Hz span five seconds and 50 integration intervals.
- `selected_model` is `inverse_square_soft_curvature_limit`; `speed_model.reference_speed_mps`, `minimum_speed_mps` and `curvature_limit_per_m` define its speed conditioning, below. `fit_speed_range_mps` describes the speeds represented in the fit, not a hard runtime limit.
- `coverage_scores` contains per-size fit diagnostics, including counts, covered fraction, normalized errors, curvature percentiles, and breakdowns by speed band and maneuver. A window is covered when its nearest candidate stays within `max_path_error_threshold_m` at every sample compared with the rollout of inferred recorded actions; normalized error divides the maximum position error by that threshold. Coverage is a corpus statistic, not a probability of success in a new scene. `diagnostic_speed_thresholds_mps` divides speed bands, and `recorded_kinematics` summarizes recorded peak lateral acceleration and curvature by band.
- `corpus_trajectories`, `corpus_windows`, `windows_per_trajectory`, `window_stride_frames`, and `seed` document the fit population and reproducibility. Each eligible ten-second trajectory contributes six five-second windows with starts one second apart. Windows are oriented to end on the left before fitting. Candidates are oriented to end on the left at the reference speed.

## Condition, decode, and roll out

For a finite nonnegative initial speed `s` in m/s, calculate once per rollout:

```text
gain = (reference_speed_mps / max(minimum_speed_mps, s))²
conditioned = [u0, u1, u2, u3, gain*v0, gain*v1, gain*v2, gain*v3]
```

The current reference is 10 m/s and the speed floor is 1 m/s. The limit is 0.1785 1/m, the 99th percentile of five-second window peak absolute curvature in the lowest initial-speed quartile (below 7.5 m/s). The corpus excludes tracks whose fitted speed falls below 1 m/s, so this is not a measurement of steering curvature at a standstill. Each Legendre polynomial has absolute value at most one on [-1, 1], so the coefficient bound limits curvature throughout the interval, including between samples. It can be conservative when terms cancel. The smooth limit scales the whole profile, preserving its shape. Integrate using the actual initial speed. Acceleration coefficients are unchanged. Apply conditioning once to the stored coefficients using the initial speed. The decoder has zero curvature offset; the bound relies on that property.

For each sample `t` and channel `j` (`0` acceleration, `1` curvature), decode `action[t][j] = offset[t][j] + sum(conditioned[i] * modes[i][2*t+j] for i in 0..7)`. The following executable Python example matches the viewer's midpoint integration. Put it beside the downloaded JSON and run it with Python 3.

```python
import json
import math
from pathlib import Path

bank = json.loads(Path('continuous-speed-bank.json').read_text())

def trajectory(bank, coefficients, initial_speed, mirror=False):
    if not math.isfinite(initial_speed) or initial_speed < 0:
        raise ValueError('initial_speed must be finite and nonnegative')
    model = bank['speed_model']
    gain = (model['reference_speed_mps'] /
            max(model['minimum_speed_mps'], initial_speed)) ** 2
    decoder = bank['decoder']
    bound = decoder['scale'][1] * sum(abs(v) for v in coefficients[4:])
    gain /= (1 + (gain * bound / model['curvature_limit_per_m']) ** 4) ** 0.25
    c = list(coefficients[:4]) + [gain * v for v in coefficients[4:]]
    dt = 1.0 / bank['sample_rate_hz']
    x = y = heading = 0.0
    speed = initial_speed
    states = [(x, y, heading, speed)]
    for t in range(bank['frames'] - 1):
        a, k = decoder['offset'][t]
        for i, value in enumerate(c):
            a += value * decoder['modes'][i][2*t]
            k += value * decoder['modes'][i][2*t+1]
        if mirror:
            k = -k
        next_speed = max(0.0, speed + a * dt)
        distance = (speed + next_speed) * dt / 2
        turn = distance * k
        x += distance * math.cos(heading + turn / 2)
        y += distance * math.sin(heading + turn / 2)
        heading += turn
        speed = next_speed
        states.append((x, y, heading, speed))
    return states

size = bank['recommended_size']
rows = bank['coefficients_by_size'][str(size)]
candidates = [trajectory(bank, row, initial_speed=8.0) for row in rows]
print('first endpoint (x, y, heading, speed):', candidates[0][-1])
```

The local frame starts at `(0, 0)`, heading zero along +x; +y and positive curvature turn left, and heading is in radians. Speed is clamped to zero after each acceleration step; reverse motion is not modeled. Each action is held for its interval; the last decoded sample has no following interval. For a world pose `(X, Y, yaw)`, rotate each local `(x, y)` by `yaw`, then translate by `(X, Y)`; add `yaw` to the local heading. Reflect curvature to generate right-hand counterparts, as in `mirror=True`. The viewer displays only candidates ending on the left at the selected speed, whereas the JSON contains the full dictionary.

## Using and extending the bank in a planner

Generate candidates at the current speed and pose, optionally include their mirrored versions, then evaluate their time-indexed states against road boundaries, obstacles and predicted traffic. Check vehicle-specific limits such as acceleration, braking, curvature, curvature rate, lateral acceleration (`speed² * curvature`), and collision clearance. Score feasible candidates for progress, comfort and goal alignment, select one, and replan as the state changes. The model is a kinematic approximation; use your vehicle model and validation pipeline before execution.

To create novel action profiles, interpolate two stored coefficient rows from the same dictionary, or perturb their coefficients in reference-speed space, then apply the same speed conditioning and decoder. Interpolation blends actions, not necessarily paths or endpoints; extrapolation and large perturbations can create implausible dynamics. Reflecting curvature gives another family of candidates. Zero coefficients decode to the offset (currently zero actions, giving straight constant-speed motion). Check every generated rollout independently; neither coverage scores nor corpus fitting certify modified candidates.
