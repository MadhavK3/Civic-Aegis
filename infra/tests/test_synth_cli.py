"""`cdk synth` through the real CLI, offline (no credentials, no lookups)."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from .conftest import INFRA_DIR, base_context

REQUIRED = ("image_tag", "alb_certificate_arn", "cognito_domain_prefix", "lambda_asset_root",
            "vpn_server_certificate_arn", "vpn_client_root_certificate_arn", "vpn_saml_provider_arn",
            "vpn_authorized_group_id")


def _cdk() -> list:
    local = INFRA_DIR / "node_modules" / ".bin" / ("cdk.cmd" if os.name == "nt" else "cdk")
    if local.exists():
        return [str(local)]
    npx = shutil.which("npx")
    if npx:
        return [npx, "--yes", "aws-cdk@2"]
    pytest.skip("CDK CLI not installed (npm install in infra/)")


@pytest.mark.parametrize("profile", ["lean", "prod"])
def test_cli_synth_all_stacks(lambda_root, tmp_path: Path, profile: str):
    context = base_context(lambda_root, profile)
    args = [*_cdk(), "synth", "--app", f'"{sys.executable}" app.py', "--quiet", "--no-notices", "--no-version-reporting",
            "--output", str(tmp_path / "cdk.out"), "-c", f"profile={profile}"]
    for key in REQUIRED:
        args += ["-c", f"{key}={context[key]}"]
    env = {**os.environ, "CDK_DISABLE_LEGACY_EXPORT_WARNING": "1", "AWS_EC2_METADATA_DISABLED": "true"}
    for var in ("AWS_PROFILE", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        env.pop(var, None)
    env["AWS_CONFIG_FILE"] = str(tmp_path / "none")
    env["AWS_SHARED_CREDENTIALS_FILE"] = str(tmp_path / "none")
    result = subprocess.run(args, cwd=INFRA_DIR, env=env, capture_output=True, text=True, timeout=600)
    assert result.returncode == 0, result.stdout[-3000:] + result.stderr[-3000:]
    manifest = json.loads((tmp_path / "cdk.out" / "manifest.json").read_text())
    stacks = {k for k, v in manifest["artifacts"].items() if v["type"] == "aws:cloudformation:stack"}
    assert {"Aegis-network", "Aegis-security", "Aegis-data", "Aegis-app", "Aegis-vpn"} <= stacks
