# Deploys the working copy to AWS. Run `aws login` first.
$ErrorActionPreference = "Stop"
$root = Join-Path $PSScriptRoot ".."
& (Join-Path $root "infra\.venv\Scripts\python.exe") (Join-Path $root "infra\scripts\deploy.py") @args
exit $LASTEXITCODE
