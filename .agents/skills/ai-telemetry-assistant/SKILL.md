---
name: ai-telemetry-assistant
description: >-
  Guidelines and specifications for the offline AI Telemetry Assistant in CIVIC-AEGIS (NIRIKSHA).
  Covers async Ollama diagnostics, heuristic rule-engine fallback, live telemetry/alert context
  injection, and dual UI integration (AiAssistantView and AiAssistantDrawer).
---

# AI Telemetry Assistant Skill

Documents the engineering guidelines and integration patterns for the offline CIVIC-AEGIS AI Assistant and diagnostic engine.

## System Role & Capabilities

1. **Air-Gapped Operation Standard:**
   - Runs completely offline without external cloud API dependencies.
   - Primary inference uses local Ollama via `httpx.AsyncClient` (`backend/app/ai/ollama.py`), loading directives from `backend/app/prompts/ollama_system_prompt.md`.
   - Falls back deterministically to `build_offline_ai_response` (`backend/app/ai/diagnostics.py`) when Ollama is unavailable.

2. **Unified Telemetry Visibility:**
   - Electrical: `ZMPT101B` water voltage probes (`>5.0V` trigger) and `PZEM-004T` AC voltage, current, active power, energy, frequency, and power factor.
   - Structural & Flood: `HC-SR04` / `JSN-SR04T` ultrasonic water depth (`>100cm`), `SW-520D` tilt switch (`is_upright`), and `MPU6050` 6-axis IMU (`pitch`, `roll`, `tilt_angle >= 15 deg`).
   - Environment & ML: `DHT11` ambient temperature (`>45C`) & humidity (`>85%`/`90%`), plus `scikit-learn` `IsolationForest` `anomaly_score` and `is_ml_anomaly`.

## Architecture & Endpoints

- `POST /api/ai/chat`: Accepts `{ message, history, active_pole }`, injects latest pole snapshots and active `OPEN` alerts (`UNRESOLVED`, `ASSIGNED`, `IN_PROGRESS`), queries Ollama asynchronously, and archives Q&A logs to Markdown (`backend/data/ai_logs/`).
- `GET /api/ai/welcome`, `GET /api/ai/config`, `POST /api/ai/config`.
- Frontend integrations: `frontend/src/components/views/AiAssistantView.tsx` and global corner drawer `frontend/src/components/AiAssistantDrawer.tsx`.
