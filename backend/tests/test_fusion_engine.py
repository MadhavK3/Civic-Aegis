from app.analytics.fusion_engine import MultiSensorFusionEngine


class TestMultiSensorFusionEngine:
    def test_electrocution_risk_edge_cases(self):
        fusion = MultiSensorFusionEngine()

        assert fusion.compute_electrocution_risk(voltage=None, water_depth=150.0) == 0.0
        assert fusion.compute_electrocution_risk(voltage=0.0, water_depth=50.0) == 0.0
        assert fusion.compute_electrocution_risk(voltage=-1.5, water_depth=50.0) == 0.0

        risk_dry = fusion.compute_electrocution_risk(voltage=3.0, water_depth=None)
        assert risk_dry == 42.0

        risk_submerged = fusion.compute_electrocution_risk(voltage=3.0, water_depth=100.0)
        assert risk_submerged > risk_dry
        assert risk_submerged == 63.0

        assert fusion.compute_electrocution_risk(voltage=12.0, water_depth=200.0) == 100.0

    def test_tilt_debounce_filter_edge_cases(self):
        fusion = MultiSensorFusionEngine()
        pole_id = 1

        packet_tilt_1 = {
            "pole_id": pole_id,
            "voltage": 2.5,
            "water_depth": 10.0,
            "is_upright": False,
        }
        alerts_1 = fusion.evaluate_hazards(packet_tilt_1)
        assert len([a for a in alerts_1 if a["alert_type"] == "tilt_collapse"]) == 0

        packet_tilt_2 = {
            "pole_id": pole_id,
            "voltage": 2.5,
            "water_depth": 10.0,
            "is_upright": False,
        }
        alerts_2 = fusion.evaluate_hazards(packet_tilt_2)
        tilt_alerts = [a for a in alerts_2 if a["alert_type"] == "tilt_collapse"]
        assert len(tilt_alerts) == 1
        assert tilt_alerts[0]["severity"] == "critical"

        packet_upright = {
            "pole_id": pole_id,
            "voltage": 2.5,
            "water_depth": 10.0,
            "is_upright": True,
        }
        alerts_3 = fusion.evaluate_hazards(packet_upright)
        assert len([a for a in alerts_3 if a["alert_type"] == "tilt_collapse"]) == 0

        alerts_4 = fusion.evaluate_hazards(packet_tilt_1)
        assert len([a for a in alerts_4 if a["alert_type"] == "tilt_collapse"]) == 0

    def test_multi_pole_tilt_counter_isolation(self):
        fusion = MultiSensorFusionEngine()
        fusion.evaluate_hazards({"pole_id": 1, "is_upright": False})
        alerts_p2 = fusion.evaluate_hazards({"pole_id": 2, "is_upright": False})
        assert not any(a["alert_type"] == "tilt_collapse" for a in alerts_p2)

        alerts_p1 = fusion.evaluate_hazards({"pole_id": 1, "is_upright": False})
        assert any(a["alert_type"] == "tilt_collapse" for a in alerts_p1)

    def test_imu_landslide_tilt_detection(self):
        fusion = MultiSensorFusionEngine()
        packet = {"pole_id": 3, "tilt_angle": 18.5, "is_upright": False}
        assert fusion.evaluate_hazards(packet) == []
        alerts = fusion.evaluate_hazards(packet)
        assert any(a["alert_type"] == "landslide_tilt" for a in alerts)

    def test_voltage_none_packet_evaluation(self):
        fusion = MultiSensorFusionEngine()
        packet = {
            "pole_id": 3,
            "voltage": None,
            "water_depth": 25.0,
            "temperature": 27.5,
            "is_upright": True,
        }
        alerts = fusion.evaluate_hazards(packet)
        assert packet["electrocution_risk_index"] == 0.0
        assert not any(a["alert_type"] == "voltage_surge" for a in alerts)

    def test_flood_thermal_and_humidity_hazards(self):
        fusion = MultiSensorFusionEngine()
        packet = {
            "pole_id": 2,
            "voltage": 1.2,
            "water_depth": 125.0,
            "temperature": 48.0,
            "humidity": 94.0,
            "is_upright": True,
        }
        alerts = fusion.evaluate_hazards(packet)
        alert_types = {a["alert_type"] for a in alerts}
        assert "flood_submersion" in alert_types
        assert "high_temperature" in alert_types
        assert "high_humidity" in alert_types
