import logging
from typing import Dict, Any, List, Optional

logger = logging.getLogger("analytics.fusion")


class MultiSensorFusionEngine:
    """Fuses multi-modal telemetry streams to assess composite hazard indices."""

    def __init__(self):
        # Maps pole_id -> consecutive tilt readings counter
        self._tilt_counters: Dict[int, int] = {}

    def compute_electrocution_risk(
        self,
        voltage: Optional[float],
        water_depth: Optional[float],
        pole_id: int = 1,
    ) -> float:
        """
        Calculates stray-voltage electrocution danger index (0.0 to 100.0) for leakage probes
        (Pole 1 ZMPT101B). Pole 2 uses a PZEM-004T grid supply meter (~110-240V RMS) which
        measures mains supply rather than floodwater leakage potential.
        """
        if pole_id == 2:
            return 0.0
        if voltage is None or voltage <= 0:
            return 0.0

        # Base stray-voltage severity for Pole 1 ZMPT101B probe: 0V -> 0, 5V -> 70, >7V -> 100
        v_score = min(100.0, (voltage / 5.0) * 70.0)

        # Submersion multiplier: standing water increases conductive contact surface area
        if water_depth is not None and water_depth > 0:
            depth_factor = min(1.5, 1.0 + (water_depth / 200.0))
            return min(100.0, round(v_score * depth_factor, 1))

        return round(v_score, 1)

    def evaluate_hazards(self, packet: Dict[str, Any]) -> List[Dict[str, Any]]:
        """
        Evaluates normalized telemetry against pole-specific hardware sensing boundaries.
        Returns alert definitions ready for persistence and Assign -> Track -> Resolve workflow.
        """
        pole_id = int(packet.get("pole_id", 1))
        alerts_to_raise: List[Dict[str, Any]] = []

        volt = packet.get("voltage")
        depth = packet.get("water_depth")
        is_upright = packet.get("is_upright")
        tilt_angle = packet.get("tilt_angle")

        # 1. Pole-specific Electrical Safety Evaluation
        # Pole 1 carries a ZMPT101B stray-voltage probe; Pole 2 carries a PZEM-004T mains meter.
        elec_risk = self.compute_electrocution_risk(volt, depth, pole_id=pole_id)
        packet["electrocution_risk_index"] = elec_risk
        if pole_id != 2 and (elec_risk >= 70.0 or (volt is not None and volt > 5.0)):
            volt_str = f"{volt:.1f}V" if volt is not None else "Unknown V"
            alerts_to_raise.append({
                "pole_id": pole_id,
                "alert_type": "voltage_surge",
                "severity": "critical",
                "title": f"Stray Voltage Leakage Hazard ({volt_str} | Index: {elec_risk}%)",
                "description": (
                    "ZMPT101B probe exceeded 5.0V stray-voltage threshold. "
                    "Note: sub-cutoff readings cannot guarantee floodwater is electrically safe."
                ),
                "trigger_value": float(volt) if volt is not None else 0.0,
                "unit": "V",
            })
        elif pole_id == 2 and volt is not None and volt > 260.0:
            alerts_to_raise.append({
                "pole_id": pole_id,
                "alert_type": "grid_overvoltage",
                "severity": "critical",
                "title": f"Grid Overvoltage Surge ({volt:.1f}V)",
                "description": (
                    "PZEM-004T mains voltage exceeded 260V utility limit. "
                    "PZEM-004T measures supply voltage only, not ground/water leakage."
                ),
                "trigger_value": float(volt),
                "unit": "V",
            })

        # 2. Structural Tilt & Landslide Detection (SW-520D and 6-Axis IMU Tilt Angle)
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

        return alerts_to_raise
