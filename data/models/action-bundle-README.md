# Continuous-speed action dictionaries

Each `dictionary-N.json` is a JSON array containing N independent eight-coefficient rows. The dictionaries are fitted independently; row indices do not correspond across sizes. `schema.json` contains the shared time grid, decoder, speed conditioning model, coefficient order and available sizes. `metadata.json` contains fit provenance and coverage diagnostics; it is not needed to decode actions. The original source model format is version 11.

`action_decoder.py` is standalone apart from NumPy. Extract the ZIP, install NumPy (`python -m pip install numpy`), and run from the extracted directory:

```python
from action_decoder import load_dictionary, decode_actions, rollout_actions

schema, coefficients = load_dictionary(256)
actions = decode_actions(coefficients, schema, initial_speed=8.0)
states = rollout_actions(actions, initial_speed=8.0, sample_rate_hz=schema["sample_rate_hz"])
print(actions.shape)  # (256, frames, 2): acceleration (m/s²), curvature (1/m)
print(states.shape)   # (256, frames, 4): x (m), y (m), yaw (radians), speed (m/s)
print(states[0, -1])
```

A single coefficient row may be supplied instead of the full dictionary. The local pose starts at (0, 0, 0), with +x forward and +y left. Actions are held for each interval; the last sample has no following interval. Speed is clamped at zero. Negate the curvature channel to mirror actions before integration.

The first four coefficients control acceleration and the last four control curvature using scaled cubic Legendre modes. `decoder.offset` consists of action pairs; each `decoder.modes` row is flattened in time-major acceleration/curvature order. The modes already include the channel scales. The decoder conditions curvature once using the initial speed: inverse-square scaling with a speed floor, followed by a smooth curvature limit based on the sum of absolute curvature coefficients. The supplied Python implements this calculation and the viewer's midpoint integration.

Coverage is a fit statistic, not a guarantee of feasibility or collision-free motion. Candidates should be checked against vehicle limits and the environment. The viewer shows only candidates ending on the left at the selected speed; each dictionary contains all fitted candidates.
