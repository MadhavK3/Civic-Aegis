---
name: spatial-map-reporting
description: >-
  Architectural and operational guidelines for the offline Live Map vector schematic,
  scalable pole navigation with search dropdowns, and PostgreSQL telemetry audit reporting.
---

# Spatial Map, Search & Audit Reporting Skill

Patterns for operating offline spatial topologies, fleet navigation, and audit reports in CIVIC-AEGIS.

## Live Vector Map (`LiveMapView.tsx`, `MapSvgCanvas.tsx`)

- **100% Offline SVG Rendering:** External map tile servers are prohibited. Coordinates live in `frontend/src/constants/mapConfig.ts` mapped onto declarative SVG (`viewBox="0 0 1000 650"`).
- **Hazard Overlays:** Highlights voltage leaks (`>5.0V`), high temperature (`>45C`), flood inundation (`>100cm`), structural tilt (`is_upright === false`), and `scikit-learn` Isolation Forest anomalies (`is_ml_anomaly`).

## Scalable Pole Navigation (`PoleSelectDropdown.tsx`)

- Searchable pole selector supporting arbitrary fleet expansion with live online, tilted, and offline status dots.

## Impact & Audit Reporting (`ReportsView.tsx`, `CompareDashboardView.tsx`)

- `GET /api/telemetry/stats`: Aggregates min/max/avg electrical, water depth, temperature, humidity, tilt angle, `tilt_incidents`, and `ml_anomalies` per pole.
- `GET /api/telemetry/export`: Exports CSV covering voltage, current, power, water depth, temperature, humidity, tilt angle, and `anomaly_score`.
- Supports browser-native Print to PDF (`window.print()`).
