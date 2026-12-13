from app.protocols.normalizer import apply_capabilities, normalize_mesh_packet

STUBBED_METER = {
    "pole_id": 1,
    "mesh_node_id": 1001,
    "water_depth": 32.5,
    "is_upright": True,
    "voltage": 1.2,
    "current": 0.0,
    "power": 0.0,
    "energy": 0.0,
    "frequency": 50.0,
    "pf": 1.0,
}


def test_stubbed_meter_zeros_are_dropped_when_no_meter_is_fitted():
    packet = normalize_mesh_packet(STUBBED_METER, source="SERIAL:COM3", seq=42)
    apply_capabilities(packet, ["water_depth", "voltage", "tilt_switch"])

    assert packet["seq"] == 42
    assert packet["voltage"] == 1.2 and packet["water_depth"] == 32.5
    for key in ("current_a", "power", "energy", "frequency", "pf"):
        assert packet[key] is None


def test_a_real_reading_is_kept_even_if_the_sensor_box_is_not_ticked():
    packet = normalize_mesh_packet({"voltage": 230.0, "current": 1.5, "power": 300.0}, source="SERIAL:COM3")
    apply_capabilities(packet, ["tilt_angle"])
    assert (packet["voltage"], packet["current_a"], packet["power"]) == (230.0, 1.5, 300.0)


def test_zero_from_an_unfitted_sensor_reads_as_not_connected():
    packet = normalize_mesh_packet({"voltage": 0.0, "water_depth": 0.0, "is_upright": True}, source="SERIAL:COM3")
    apply_capabilities(packet, ["tilt_angle"])
    assert packet["voltage"] is None and packet["water_depth"] is None and packet["is_upright"] is None


def test_unknown_hardware_keeps_everything_it_sends():
    packet = normalize_mesh_packet(STUBBED_METER, source="SERIAL:COM3")
    apply_capabilities(packet, [])
    assert packet["current_a"] == 0.0


def test_meter_readings_pass_through():
    raw = {"pole_id": 2, "voltage": 230.1, "current": 1.25, "power": 287.6, "energy": 1.4}
    packet = normalize_mesh_packet(raw, source="MQTT:civic-aegis/poles/2/telemetry", seq=7)
    assert packet["voltage"] == 230.1 and packet["current_a"] == 1.25 and packet["power"] == 287.6


def test_angle_never_invents_a_tilt_switch_reading():
    raw = {"pole_id": 3, "accel_x": 0.0, "accel_y": 0.0, "accel_z": 9.81}
    packet = normalize_mesh_packet(raw, source="SERIAL:COM3")
    assert packet["tilt_angle"] == 0.0
    assert packet["is_upright"] is None
    assert packet["water_depth"] is None


def test_tilt_switch_never_invents_an_angle():
    packet = normalize_mesh_packet({"pole_id": 1, "is_upright": False}, source="SERIAL:COM3")
    assert packet["is_upright"] is False
    assert packet["tilt_angle"] is None


def test_environmental_and_gas_fields_are_not_carried():
    raw = {"pole_id": 3, "temperature": 27.0, "humidity": 55.0, "co_raw": 2048, "air_quality_raw": 1024}
    packet = normalize_mesh_packet(raw, source="SERIAL:COM3")
    for removed in ("temperature", "humidity", "co_raw", "air_quality_raw", "mq7", "mq135"):
        assert removed not in packet
