from typing import List, Dict, Any, Optional


def build_offline_ai_response(
    query: str,
    latest_by_pole: Dict[int, Dict[str, Any]],
    active_alerts: List[Dict[str, Any]],
    stats_data: Dict[str, Any],
    active_pole: Optional[int] = None,
) -> str:
    """Evaluates query intents against current hardware telemetry snapshot."""
    q = query.lower().strip()

    voltage_hazards = [p for p, data in latest_by_pole.items() if (data.get("voltage") or 0) > 5.0]
    fallen_poles = [
        p for p, data in latest_by_pole.items()
        if data.get("is_upright") is False or (data.get("tilt_angle") or 0) >= 15.0
    ]
    flood_poles = [p for p, data in latest_by_pole.items() if (data.get("water_depth") or 0) > 100.0]
    thermal_poles = [p for p, data in latest_by_pole.items() if (data.get("temperature") or 0) > 45.0]
    ml_anomalies = [p for p, data in latest_by_pole.items() if data.get("is_ml_anomaly") is True]

    if any(k in q for k in ["health", "status", "overview", "diagnos", "system state", "condition"]):
        lines = ["### CIVIC-AEGIS Fleet Diagnostic Assessment\n"]
        if not voltage_hazards and not fallen_poles and not flood_poles and not thermal_poles and not ml_anomalies:
            lines.append("**[OK] Fleet Condition: OPTIMAL**")
            lines.append("All active poles report safe electrical, flood, thermal, and structural orientation metrics.\n")
        else:
            lines.append("**[WARNING] Fleet Condition: HAZARD ALERTS ACTIVE**\n")
            if voltage_hazards:
                lines.append(f"- **[CRITICAL] Electrocution Hazard:** Voltage breach on Pole {', '.join(map(str, voltage_hazards))}.")
            if fallen_poles:
                lines.append(f"- **[CRITICAL] Structural Tilt:** Inclination breach on Pole {', '.join(map(str, fallen_poles))}.")
            if flood_poles:
                lines.append(f"- **[WARNING] Submersion:** Water depth > 100cm on Pole {', '.join(map(str, flood_poles))}.")
            if thermal_poles:
                lines.append(f"- **[WARNING] High Temperature:** Ambient > 45C on Pole {', '.join(map(str, thermal_poles))}.")
            if ml_anomalies:
                lines.append(f"- **[INFO] ML Isolation Forest Anomaly:** Multivariate drift on Pole {', '.join(map(str, ml_anomalies))}.")

        lines.append("\n**Current Mesh Telemetry Snapshot:**")
        for p in sorted(set([1, 2, 3]) | set(latest_by_pole.keys())):
            d = latest_by_pole.get(p)
            if d:
                v = d.get("voltage")
                w = d.get("water_depth")
                pwr = d.get("power")
                t = d.get("temperature")
                tilt = d.get("tilt_angle")
                up = "Upright" if d.get("is_upright") is not False else "TILTED"
                lines.append(
                    f"- **Pole {p}**: {up}"
                    f" | Volt: {f'{v:.1f}V' if v is not None else 'N/A'}"
                    f" | Depth: {f'{w:.1f}cm' if w is not None else 'N/A'}"
                    f" | Power: {f'{pwr:.1f}W' if pwr is not None else 'N/A'}"
                    f" | Temp: {f'{t:.1f}C' if t is not None else 'N/A'}"
                    f" | Tilt: {f'{tilt:.1f}deg' if tilt is not None else 'N/A'}"
                )
            else:
                lines.append(f"- **Pole {p}**: No recent packet received.")
        return "\n".join(lines)

    if any(k in q for k in ["volt", "electric", "shock", "current", "power", "energy", "pzem"]):
        lines = ["### Electrical Safety Diagnostic\n"]
        p1 = latest_by_pole.get(1, {})
        p2 = latest_by_pole.get(2, {})
        v1 = p1.get("voltage")
        v2 = p2.get("voltage")
        p2_power = p2.get("power")
        p2_curr = p2.get("current_ma")
        lines.append(f"- **Pole 1 (ZMPT101B Leakage Potential):** {f'{v1:.2f} V' if v1 is not None else 'No reading'}")
        if v1 is not None and v1 > 5.0:
            lines.append("  - **[CRITICAL]** Lethal leakage potential in flooded zone (> 5.0V).")
        else:
            lines.append("  - **[OK]** Within safe leakage threshold (< 5.0V).")
        lines.append("- **Pole 2 (PZEM-004T Grid Telemetry):**")
        lines.append(f"  - AC Voltage: {f'{v2:.1f} V' if v2 is not None else 'Not Connected'}")
        lines.append(f"  - Current: {f'{p2_curr:.2f} A' if p2_curr is not None else 'Not Connected'}")
        lines.append(f"  - Active Power: {f'{p2_power:.1f} W' if p2_power is not None else 'Not Connected'}")
        return "\n".join(lines)

    if any(k in q for k in ["water", "depth", "flood", "submersion"]):
        lines = ["### Water Depth & Inundation Analysis\n"]
        target_poles = [active_pole] if active_pole in latest_by_pole else [1, 2]
        for pid in target_poles:
            depth = latest_by_pole.get(pid, {}).get("water_depth")
            lines.append(f"- **Pole {pid} Ultrasonic Depth:** {f'{depth:.1f} cm' if depth is not None else 'Not connected'}")
            if depth is not None:
                if depth > 100:
                    lines.append("  - **[CRITICAL]** Water depth surpassed the 100cm flood threshold.")
                elif depth > 50:
                    lines.append("  - **[WARNING]** Moderate water accumulation (50cm - 100cm).")
                else:
                    lines.append("  - **[OK]** Water level within normal limits (< 50cm).")
        return "\n".join(lines)

    if any(k in q for k in ["temp", "heat", "humid", "thermal", "weather", "dht"]):
        lines = ["### Ambient Temperature & Humidity Analysis\n"]
        for p in sorted(latest_by_pole.keys()) or [3]:
            data = latest_by_pole.get(p, {})
            t = data.get("temperature")
            h = data.get("humidity")
            lines.append(
                f"- **Pole {p}:** Temp={f'{t:.1f} C' if t is not None else 'Not Connected'}, "
                f"Humidity={f'{h:.1f}%' if h is not None else 'Not Connected'}"
            )
            if t is not None and t > 45.0:
                lines.append("  - **[WARNING]** Enclosure temperature exceeded 45.0 C margin.")
        return "\n".join(lines)

    if any(k in q for k in ["tilt", "fallen", "fall", "collapse", "orientation", "imu", "angle", "pitch", "roll"]):
        lines = ["### Structural Orientation & IMU Kinematics\n"]
        for p in [1, 2, 3]:
            data = latest_by_pole.get(p, {})
            up = data.get("is_upright")
            angle = data.get("tilt_angle")
            angle_txt = f" (tilt={angle:.1f} deg)" if angle is not None else ""
            if up is False or (angle is not None and angle >= 15.0):
                lines.append(f"- **[CRITICAL] Pole {p}: TILTED / COLLAPSED{angle_txt}.** Field inspection required.")
            elif up is True:
                lines.append(f"- **[OK] Pole {p}: Vertically Upright{angle_txt}.**")
            else:
                lines.append(f"- **[INFO] Pole {p}: No orientation data available.**")
        return "\n".join(lines)

    if any(k in q for k in ["anomaly", "ml", "isolation", "forest", "score"]):
        lines = ["### ML Isolation Forest & Anomaly Status\n"]
        for p in [1, 2, 3]:
            d = latest_by_pole.get(p, {})
            score = d.get("anomaly_score")
            flagged = d.get("is_ml_anomaly")
            status = "ANOMALY" if flagged else "NORMAL"
            lines.append(f"- **Pole {p}:** {status} (score={f'{score:.3f}' if score is not None else 'Warmup/N/A'})")
        return "\n".join(lines)

    lines = [
        "### CIVIC-AEGIS Telemetry Assistant\n",
        f"Active open alerts: {len(active_alerts)}. Historical records analyzed: {stats_data.get('sample_count', 0)}. Try asking:",
        "- *'Assess overall fleet health'*",
        "- *'Check voltage leakage and electrocution safety'*",
        "- *'What is the current water submersion level?'*",
        "- *'Check temperature and humidity levels'*",
        "- *'Verify pole tilt and IMU orientation'*",
        "- *'Report Isolation Forest anomaly scores'*",
    ]
    return "\n".join(lines)
