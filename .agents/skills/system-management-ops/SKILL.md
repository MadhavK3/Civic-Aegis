---
name: system-management-ops
description: >-
  Operational runbooks, management CLI (manage.ps1), service orchestration,
  process monitoring, and logging conventions for the CIVIC-AEGIS dashboard stack.
---

# System Operations & Management CLI Skill

Operational runbooks and process controls using [manage.ps1](file:///d:/proj/Civic-Aegis/manage.ps1).

## Management CLI (`manage.ps1`)

| Action | Syntax | Behavior |
| :--- | :--- | :--- |
| **Start** | `.\manage.ps1 start` | Launches Ollama (`11434`), FastAPI Uvicorn (`8000`), and Vite (`5173`) logging to `logs/`. |
| **Debug** | `.\manage.ps1 debug` | Runs backend & frontend in current PowerShell console with tagged live logs. |
| **Stop** | `.\manage.ps1 stop` | Stops processes listening on ports `11434`, `8000`, and `5173`. |
| **Restart** | `.\manage.ps1 restart` | Stops then restarts all services. |
| **Status** | `.\manage.ps1 status` | Inspects TCP port listeners for Ollama, FastAPI, and Vite. |
| **Logs** | `.\manage.ps1 logs` | Streams `logs/backend.log`. |

## Diagnostics & Verification

```powershell
# Check API & WebSocket readiness
Invoke-RestMethod http://127.0.0.1:8000/api/ports
Invoke-RestMethod http://127.0.0.1:8000/api/telemetry/recent?limit=5

# Verify PostgreSQL schema & indexes
python backend/init_postgres.py
```
