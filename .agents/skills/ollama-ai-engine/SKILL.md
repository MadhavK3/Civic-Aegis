---
name: ollama-ai-engine
description: >-
  Running and configuring the local Ollama daemon used by CIVIC-AEGIS. Use when changing model
  settings, timeouts, or debugging why the assistant falls back to rule-based answers.
---

# Ollama engine

Code layout and tool rules are in the `ai-telemetry-assistant` skill.

- Endpoint: `OLLAMA_HOST` (default `http://127.0.0.1:11434`), `/api/chat`, streamed.
- Model: `OLLAMA_MODEL` (default `qwen2.5:7b`). Get it with `ollama pull qwen2.5:7b`. It must support tool calls.
- Timeouts in `ollama.py`: 3 s to connect, 180 s to answer, 2 s for the availability check (`/api/tags`).
- `ModelUnavailable` is raised only before any output, so the router can fall back cleanly.
- Chats are logged to `backend/data/ai_logs/` when `SAVE_AI_MARKDOWN=true`.
- `POST /api/ai/config` changes host and model in memory only; a restart reads `.env` again.
