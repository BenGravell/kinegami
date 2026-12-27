from xml.etree.ElementTree import Element

from src.primitives import (
    ActionBasis,
    continuous_speed_coefficients,
    speed_conditioned_coefficients,
)

# Used by tests to reconstruct and validate exported decoder records.
ActionBasis.from_record  # noqa: B018
speed_conditioned_coefficients  # noqa: B018
continuous_speed_coefficients  # noqa: B018

# ElementTree serializes the NVDB query's EXCLUDE field in tostring().
Element.text  # noqa: B018
