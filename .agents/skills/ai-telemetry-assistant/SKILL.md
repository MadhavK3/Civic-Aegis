---
name: ai-telemetry-assistant
description: >-
  The CIVIC-AEGIS assistant: tool-calling chat over a local Ollama model, confirm-before-change
  actions, rule-based fallback, and the docked AssistantPanel. Use when changing anything under
  backend/app/ai/, the /api/ai routes or frontend/src/components/assistant/.
---

# Assistant

Already built. Extend it, do not add a second chat UI or a second AI client.

| Part | File |
| :--- | :--- |
| Streaming tool-call loop (`chat_with_tools`, at most 5 rounds) | `backend/app/ai/ollama.py` |
| Tools the model may call (`TOOL_DEFINITIONS`, `AssistantToolbox`) | `backend/app/ai/tools.py` |
| Answers when the model is unavailable | `backend/app/ai/diagnostics.py` |
| Routes: `POST /api/ai/chat` (streamed), `GET /api/ai/status`, `GET`/`POST /api/ai/config` | `backend/app/routers/ai_assistant.py` |
| System prompt | `backend/app/prompts/ollama_system_prompt.md` |
| Docked panel and stream client | `frontend/src/components/assistant/` |

Rules:
- A new capability is a new tool: add its definition and a `_tool_<name>` method.
- Tools never expose passwords and never change anything. Changes are proposed (`_propose`) and applied only after the operator presses Confirm.
- Model settings come from `OLLAMA_HOST` and `OLLAMA_MODEL` (default `qwen2.5:7b`).
- Tests use a fake model (`backend/tests/test_ai.py`, `frontend/e2e/fake-ollama.mjs`); never require a running Ollama.
