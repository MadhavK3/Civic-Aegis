import logging
from typing import Dict, Any, List, Optional

logger = logging.getLogger("analytics.fusion")


class MultiSensorFusionEngine:
    """Fuses multi-modal telemetry streams to assess composite hazard indices."""

    def __init__(self):
        # Maps pole_id -> consecutive tilt readings counter
        self._tilt_counters: Dict[int, int] = {}

    def compute_electrocution_risk(self, voltage: Optional[float], water_depth: Optional[float]) -> float:
        """
        Calculates composite electrocution danger index (0.0 to 100.0).
        Fuses conductive water submersion with electrification potential.
        """
        if voltage is None or voltage <= 0:
            return 0.0

        # Base voltage severity: 0V -> 0, 5V -> 70, >7V -> 100
        v_score = min(100.0, (voltage / 5.0) * 70.0)

        # Submersion multiplier: higher water depth increases conductance surface area
        if water_depth is not None and water_depth > 0:
            depth_factor = min(1.5, 1.0 + (water_depth / 200.0))
            return min(100.0, round(v_score * depth_factor, 1))

        return round(v_score, 1)

    def evaluate_hazards(self, packet: Dict[str, Any]) -> List[Dict[str, Any]]:
        """
        Evaluates normalized telemetry against composite indices and hardware safety margins.
        Returns alert definitions ready for persistence and Assign -> Track -> Resolve workflow.
        """
        pole_id = int(packet.get("pole_id", 1))
        alerts_to_raise: List[Dict[str, Any]] = []

        volt = packet.get("voltage")
        depth = packet.get("water_depth")
        temp = packet.get("temperature")
        humidity = packet.get("humidity")
        is_upright = packet.get("is_upright")
        tilt_angle = packet.get("tilt_angle")

        # 1. Electrocution Risk Index (ZMPT101B / PZEM voltage + ultrasonic flood level)
        elec_risk = self.compute_electrocution_risk(volt, depth)
        packet["electrocution_risk_index"] = elec_risk
        if elec_risk >= 70.0 or (volt is not None and volt > 5.0):
            volt_str = f"{volt:.1f}V" if volt is not None else "Unknown V"
            alerts_to_raise.append({
                "pole_id": pole_id,
                "alert_type": "voltage_surge",
                "severity": "critical",
                "title": f"Electrocution Hazard ({volt_str} | Risk: {elec_risk}%)",
                "description": "Electrical potential in flooded zone exceeds safe threshold.",
                "trigger_value": float(volt) if volt is not None else 0.0,
                "unit": "V",
            })

        # 2. Ambient Thermal & Humidity Margin (DHT11)
        if temp is not None and temp > 45.0:
            alerts_to_raise.append({
                "pole_id": pole_id,
                "alert_type": "high_temperature",
                "severity": "warning",
                "title": f"High Enclosure Temperature ({temp:.1f}°C)",
                "description": "Ambient temperature breached the 45.0°C operating margin.",
                "trigger_value": float(temp),
                "unit": "°C",
            })

        if humidity is not None and humidity > 90.0:
            alerts_to_raise.append({
                "pole_id": pole_id,
                "alert_type": "high_humidity",
                "severity": "warning",
                "title": f"High Moisture Saturation ({humidity:.1f}%)",
                "description": "Enclosure relative humidity exceeded 90% condensation threshold.",
                "trigger_value": float(humidity),
                "unit": "%",
            })

        # 3. Structural Tilt & Landslide Detection (SW-520D and 6-Axis IMU Tilt Angle)
        is_tilted = (is_upright is False) or (tilt_angle is not None and tilt_angle >= 15.0)
        if is_tilted:
            self._tilt_counters[pole_id] = self._tilt_counters.get(pole_id, 0) + 1
            if self._tilt_counters[pole_id] >= 2:
                angle_str = f" ({tilt_angle:.1f}°)" if tilt_angle is not None else ""
                alerts_to_raise.append({
                    "pole_id": pole_id,
                    "alert_type": "landslide_tilt" if tilt_angle is not None and tilt_angle >= 15.0 else "tilt_collapse",
                    "severity": "critical",
                    "title": f"Structural Tilt Hazard{angle_str}",
                    "description": "Sustained pole inclination breach confirmed across consecutive packets.",
                    "trigger_value": float(tilt_angle) if tilt_angle is not None else 0.0,
                    "unit": "°" if tilt_angle is not None else "",
                })
        else:
            self._tilt_counters[pole_id] = 0

        # 4. Flood Submersion Hazard (> 100cm)
        if depth is not None and depth > 100.0:
            alerts_to_raise.append({
                "pole_id": pole_id,
                "alert_type": "flood_submersion",
                "severity": "warning",
                "title": f"Water Submersion Flood Level ({depth:.1f}cm)",
                "description": "Water level surpassed the 100cm flood threshold.",
                "trigger_value": float(depth),
                "unit": "cm",
            })

        return alerts_to_raise
