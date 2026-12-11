---
description: Verify backend tests, frontend lint/tests/build, OpenAPI docs, and GitHub Actions CI before finishing changes
---

# Verification and CI Release Workflow

Run this workflow after code changes to verify both backend and frontend quality gates locally and on GitHub Actions.

1. Run the backend test suite (covering Kalman, EWMA/CUSUM, IsolationForest, Fusion Engine, Mesh Normalization, MQTT reconnect, and Alert Assign/Track/Resolve APIs):
```powershell
Push-Location backend
python -m pytest -v
Pop-Location
```

2. Run frontend linting, unit tests, TypeScript check, and Vite production build:
```powershell
Push-Location frontend
npm run lint
npm run test
npm run build
Pop-Location
```

3. Verify the OpenAPI documentation generator still imports `backend/main.py` cleanly:
```powershell
python scripts/generate_api_docs.py "$env:TEMP\civic_aegis_docs_check"
Remove-Item -Recurse -Force "$env:TEMP\civic_aegis_docs_check" -ErrorAction SilentlyContinue
```

4. Commit and push to `main`, then monitor the `CI Checks` workflow (`.github/workflows/ci.yml`) via GitHub CLI:
```powershell
$runId = gh run list --branch main --workflow "CI Checks" --limit 1 --json databaseId -q ".[0].databaseId"
gh run watch $runId --exit-status
```
