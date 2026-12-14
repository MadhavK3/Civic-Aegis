param(
    [string]$Region = $env:AWS_REGION
)

$ErrorActionPreference = "Stop"

if (-not $Region) {
    Write-Error "Set AWS_REGION or pass -Region <aws-region>."
    exit 1
}

$env:AWS_REGION = $Region
$env:CDK_DEFAULT_REGION = $Region

$infraDir = Join-Path $PSScriptRoot "..\infra"
Push-Location $infraDir
try {
    .\node_modules\.bin\cdk.cmd deploy --all --require-approval never --app ".venv\Scripts\python.exe app.py"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
finally {
    Pop-Location
}

$ip = aws lightsail get-static-ips --region $Region --query "staticIps[0].ipAddress" --output text
if ($ip -and $ip -ne "None") {
    Write-Host "Site URL: https://$ip"
}
