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
            "is_upright": True,
        }
        alerts = fusion.evaluate_hazards(packet)
        assert packet["electrocution_risk_index"] == 0.0
        assert not any(a["alert_type"] == "voltage_surge" for a in alerts)

    def test_pole2_pzem_mains_voltage_not_flagged_as_leakage(self):
        fusion = MultiSensorFusionEngine()
        # Pole 2 carries a PZEM-004T mains supply meter; 230V is normal grid voltage, not water leakage.
        packet_normal = {
            "pole_id": 2,
            "voltage": 230.1,
            "current_ma": 1.25,
            "water_depth": 15.0,
            "is_upright": True,
        }
        alerts_normal = fusion.evaluate_hazards(packet_normal)
        assert packet_normal["electrocution_risk_index"] == 0.0
        assert not any(a["alert_type"] == "voltage_surge" for a in alerts_normal)
        assert alerts_normal == []

        # Pole 2 overvoltage (>260V) should raise grid_overvoltage
        packet_surge = {
            "pole_id": 2,
            "voltage": 272.0,
            "water_depth": 15.0,
            "is_upright": True,
        }
        alerts_surge = fusion.evaluate_hazards(packet_surge)
        assert any(a["alert_type"] == "grid_overvoltage" for a in alerts_surge)

    def test_environmental_and_standalone_flood_alerts_omitted(self):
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
        assert "flood_submersion" not in alert_types
        assert "high_temperature" not in alert_types
        assert "high_humidity" not in alert_types
        assert alerts == []
