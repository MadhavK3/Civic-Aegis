---
name: react-iot-dashboard
description: >-
  Design guidelines, component patterns, performance optimizations, and offline rules
  for building React + Vite IoT dashboards with WebSockets, Recharts, Vitest, and laboratory-grade light aesthetics.
---

# React + Vite IoT Dashboard Skill

Component architecture, state management, real-time throttling, and testing guidelines for `frontend/`.

## Design & Air-Gapped Standards

- **Light Laboratory Theme:** `#f8fafc` (`slate-50`) background, `#ffffff` cards (`border-slate-200`), `#2563eb` cobalt accents, slate typography (`#0f172a`, `#334155`, `#64748b`).
- **Offline Assets:** `@fontsource/inter` fonts and `lucide-react` icons only; zero external CDN links in `index.html` or CSS.
- **Safety Modals & Banners:** `VoltageEmergencyModal.tsx` triggers on active voltage leakage (`>5.0V`); `HazardBanners.tsx` and `RealtimeIncidentsBanner.tsx` cover tilt collapse, flood submersion, thermal/humidity thresholds, ML anomalies, and offline timeouts.

## Real-Time Performance & Data Integrity

- **Sliding Window & rAF Throttling:** `useWebSocketTelemetry.ts` keeps a 90-point rolling history buffer flushed via `window.requestAnimationFrame`.
- **Inactive Sensor Guard:** Render `Not Connected` whenever `sensors[key].status === "NOT_CONNECTED"` or value is `null`, never `0`.
- **Alert Workflow (`useAlerts.ts`, `AlertsTable.tsx`):** Supports `UNRESOLVED -> ASSIGNED -> IN_PROGRESS -> RESOLVED` transitions (`assignAlert`, `updateAlertStatus`, `resolveAlert`) synchronized via WebSocket (`NEW_ALERT`, `ALERT_UPDATED`, `ALERT_RESOLVED`).
- **Multi-View Impact Analysis:** Keep `CustomizableDashboard`, `CompareDashboardView`, `FleetNodesView`, `LiveMapView`, `HistoryView`, `ReportsView`, `AlertsHistoryView`, `AiAssistantView`, and `SettingsView` aligned around electrical, ultrasonic flood, DHT11 thermal/humidity, 6-axis IMU tilt, and Isolation Forest anomaly signals.

## Commands

```powershell
Push-Location frontend
npm run lint
npm run test
npm run build
Pop-Location
```
