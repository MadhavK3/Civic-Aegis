import time
from typing import Any, Dict
from app.analytics.tilt_kinematics import compute_tilt_angles

_METER_FIELDS = ("current_a", "power", "energy", "frequency", "pf")


def normalize_mesh_packet(data: Dict[str, Any], source: str, seq: int = 1) -> Dict[str, Any]:
    """
    Turns a raw serial or MQTT message into the flat internal packet.
    A reading the message does not carry stays None.

    The tilt switch (`is_upright`) and the measured angle (`tilt_angle`) are kept
    apart: neither is ever filled in from the other.
    """
    reported = data.get("pole_id")
    packet: Dict[str, Any] = {
        "seq": data.get("seq", seq),
        "timestamp": round(float(data.get("timestamp", time.time())), 3),
        "pole_id": None if reported is None else int(reported),
        "mesh_node_id": data.get("mesh_node_id"),
        "node_uid": data.get("node_uid"),
        "network": data.get("network"),
        "water_depth": data.get("water_depth"),
        "is_upright": data.get("is_upright"),
        "voltage": data.get("voltage"),
        "current_a": data.get("current", data.get("current_a")),
        "power": data.get("power"),
        "energy": data.get("energy"),
        "frequency": data.get("frequency"),
        "pf": data.get("pf"),
        "source": source,
    }
    for axis in ("accel_x", "accel_y", "accel_z", "gyro_x", "gyro_y", "gyro_z"):
        packet[axis] = data.get(axis)
    packet.update(compute_tilt_angles(packet["accel_x"], packet["accel_y"], packet["accel_z"]))
    if data.get("tilt_angle") is not None and packet["tilt_angle"] is None:
        packet["tilt_angle"] = data["tilt_angle"]
    return packet


def _drop_failed_meter_read(packet: Dict[str, Any]):
    """
    The PZEM-004T firmware sends 0 for every field when the meter does not answer.
    A real read always carries the mains frequency (the meter is powered from the
    AC side and the firmware substitutes 50 Hz for a missing one), so voltage 0
    with frequency 0 or absent is "no reading", not "0 V": shown as not connected
    rather than as safe. A non-zero voltage is never discarded.

    Not done for the ultrasonic sensor: its timeout is sent as 0 cm, which is also
    what a dry site reads after clamping, so the packet cannot tell them apart.
    """
    if packet.get("voltage") not in (0, None) or packet.get("frequency"):
        return
    if all(not packet.get(k) for k in _METER_FIELDS):
        for key in _METER_FIELDS:
            packet[key] = None
        packet["voltage"] = None


def apply_capabilities(packet: Dict[str, Any], sensors) -> Dict[str, Any]:
    """
    Some firmware sends 0 for hardware it does not have. A zero from a sensor the
    node is not fitted with becomes "not connected". Anything non-zero is kept,
    so a wrong tick box can never hide a real hazard.
    """
    if not sensors:
        return packet
    if "power_meter" not in sensors and all(not packet.get(k) for k in ("current_a", "power", "energy")):
        for key in _METER_FIELDS:
            packet[key] = None
    if "power_meter" in sensors:
        _drop_failed_meter_read(packet)
    for sensor, key in (("water_depth", "water_depth"), ("voltage", "voltage")):
        if sensor not in sensors and packet.get(key) == 0 and not (sensor == "voltage" and "power_meter" in sensors):
            packet[key] = None
    if "tilt_switch" not in sensors and packet.get("is_upright") is True:
        packet["is_upright"] = None
    return packet
