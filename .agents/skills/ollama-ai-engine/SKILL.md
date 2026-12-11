---
name: ollama-ai-engine
description: >-
  Operational specifications for the offline Ollama local LLM inference engine in CIVIC-AEGIS.
  Covers lightweight model selection (Qwen 2.5 0.5B / Llama 3.2 1B), async httpx calls,
  system prompt injection, Windows binary discovery, and heuristic fallback.
---

# Ollama AI Engine Skill

Documents configuration, prompt construction, and failover for the local Ollama daemon in CIVIC-AEGIS.

## Offline Standard & Models

- Inference runs strictly locally via `http://127.0.0.1:11434/api/chat`.
- Recommended lightweight CPU models: `qwen2.5:0.5b` (default) or `llama3.2:1b`.
- Windows service orchestration (`manage.ps1`) checks PATH and common local install paths (`$env:LOCALAPPDATA\Programs\Ollama\ollama.exe`, `C:\Program Files\Ollama\ollama.exe`).

## Configuration (`backend/.env`)

```ini
OLLAMA_HOST=http://127.0.0.1:11434
OLLAMA_MODEL=qwen2.5:0.5b
SAVE_AI_MARKDOWN=true
AI_MARKDOWN_DIR=data/ai_logs
```

## Async Inference & System Prompt Injection

- `backend/app/ai/ollama.py` uses `httpx.AsyncClient(timeout=10.0)` inside `async def query_ollama(...)` so inference never blocks the FastAPI event loop.
- Loads base operational directives from `backend/app/prompts/ollama_system_prompt.md` and appends:
  - Optional `active_pole` focus.
  - Latest snapshot per pole (`is_upright`, `tilt_angle`, `voltage`, `current_ma`, `power`, `water_depth`, `temperature`, `humidity`, `is_ml_anomaly`, `anomaly_score`).
  - Active incident alert statuses and assignees.
- If Ollama is stopped or times out, `/api/ai/chat` seamlessly falls back to `build_offline_ai_response` (`backend/app/ai/diagnostics.py`).
