"""Hazard limits shared by alerting, the wire format and the assistant."""
from typing import Any, Dict

VOLTAGE_ALARM_V = 5.0
TILT_ALARM_DEG = 15.0
# Used until a node's own warning depth is calibrated in Settings
DEFAULT_FLOOD_WARNING_CM = 15.0


def is_tilted(reading: Dict[str, Any]) -> bool:
    """True when either the tilt switch or the measured angle says the pole has leaned."""
    angle = reading.get("tilt_angle")
    return reading.get("is_upright") is False or (angle is not None and angle >= TILT_ALARM_DEG)
