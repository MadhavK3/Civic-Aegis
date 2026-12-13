from app.protocols.normalizer import normalize_mesh_packet


class TestMeshProtocolNormalizer:
    def test_pole1_hides_stubbed_zero_pzem_fields(self):
        # Pole 1 firmware emits stubbed 0.0 for PZEM fields without physical hardware
        raw = {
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
        res = normalize_mesh_packet(raw, source="SERIAL:COM3", seq=42)

        assert res["seq"] == 42
        assert res["pole_id"] == 1
        assert res["sensors"]["voltage"]["status"] == "CONNECTED"
        assert res["sensors"]["water_depth"]["status"] == "CONNECTED"
        assert res["sensors"]["current"]["status"] == "NOT_CONNECTED"
        assert res["current_ma"] is None
        assert res["power"] is None

    def test_pole2_keeps_active_pzem_telemetry(self):
        raw = {
            "pole_id": 2,
            "mesh_node_id": 1002,
            "voltage": 230.1,
            "current": 1.25,
            "power": 287.6,
            "energy": 1.4,
            "frequency": 50.0,
            "pf": 0.99,
            "water_depth": 15.0,
            "is_upright": True,
        }
        res = normalize_mesh_packet(raw, source="MQTT:civic-aegis/poles/2/telemetry", seq=7)

        assert res["sensors"]["voltage"]["val"] == 230.1
        assert res["sensors"]["current"]["status"] == "CONNECTED"
        assert res["current_ma"] == 1.25
        assert res["power"] == 287.6

    def test_pole3_imu_kinematics_strips_environmental_fields(self):
        raw = {
            "pole_id": 3,
            "temperature": 28.4,
            "humidity": 65.0,
            "mpu_temperature": 34.2,
            "accel_x": 0.0,
            "accel_y": 0.0,
            "accel_z": 9.81,
        }
        res = normalize_mesh_packet(raw, source="SERIAL:COM3", seq=9)

        assert res["sensors"]["tilt_angle"]["status"] == "CONNECTED"
        assert res["tilt_angle"] == 0.0
        assert res["is_upright"] is True
        assert res["sensors"]["water_depth"]["status"] == "NOT_CONNECTED"
        assert res["water_depth"] is None

    def test_environmental_and_gas_fields_not_present_in_normalized_packet(self):
        raw = {
            "pole_id": 3,
            "temperature": 27.0,
            "humidity": 55.0,
            "mpu_temperature": 33.1,
            "pressure": 1013.2,
            "co_raw": 2048,
            "air_quality_raw": 1024,
        }
        res = normalize_mesh_packet(raw, source="SERIAL:COM3")
        for removed in ("temperature", "humidity", "mpu_temperature", "pressure", "mq7", "mq135", "mq136", "mq2"):
            assert removed not in res
            assert removed not in res["sensors"]
