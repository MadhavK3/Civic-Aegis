"""Shared fixtures. Lambda code is a one-line placeholder written to a temp dir, only for tests."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

import aws_cdk as cdk
import pytest

from aegis_infra.build import AegisStacks, build
from aegis_infra.config import LAMBDA_NAMES, AegisConfig

INFRA_DIR = Path(__file__).resolve().parent.parent
TEST_ACCOUNT = "111111111111"


def base_context(lambda_root: Path, profile: str) -> Dict[str, Any]:
    context = json.loads((INFRA_DIR / "cdk.json").read_text())["context"]
    context.update({
        "profile": profile,
        "account": TEST_ACCOUNT,
        "lambda_asset_root": str(lambda_root),
        "image_tag": "test",
        "alb_certificate_arn": f"arn:aws:acm:ap-south-1:{TEST_ACCOUNT}:certificate/00000000-0000-0000-0000-000000000000",
        "cognito_domain_prefix": "aegis-test",
        "voice_origination_identity": "phone-test",
        "alarm_emails": ["alerts@example.com"],
        "vpn_server_certificate_arn": f"arn:aws:acm:ap-south-1:{TEST_ACCOUNT}:certificate/11111111-1111-1111-1111-111111111111",
        "vpn_client_root_certificate_arn": f"arn:aws:acm:ap-south-1:{TEST_ACCOUNT}:certificate/22222222-2222-2222-2222-222222222222",
        "vpn_saml_provider_arn": f"arn:aws:iam::{TEST_ACCOUNT}:saml-provider/test-idp",
        "vpn_authorized_group_id": "operators",
    })
    return context


@pytest.fixture(scope="session")
def lambda_root(tmp_path_factory) -> Path:
    root = tmp_path_factory.mktemp("lambdas")
    for name in LAMBDA_NAMES:
        folder = root / name
        folder.mkdir()
        (folder / "handler.py").write_text("def handler(event, context):\n    return event\n")
    return root


def synth(lambda_root: Path, profile: str, **overrides: Any) -> AegisStacks:
    context = base_context(lambda_root, profile)
    context.update(overrides)
    app = cdk.App(context=context)
    stacks = build(app, AegisConfig.from_node(app.node))
    app.synth()
    return stacks


_cache: Dict[str, AegisStacks] = {}


@pytest.fixture(scope="session", params=["lean", "prod"])
def stacks(request, lambda_root) -> AegisStacks:
    profile = request.param
    if profile not in _cache:
        _cache[profile] = synth(lambda_root, profile)
    return _cache[profile]


@pytest.fixture(scope="session")
def lean(lambda_root) -> AegisStacks:
    if "lean" not in _cache:
        _cache["lean"] = synth(lambda_root, "lean")
    return _cache["lean"]


@pytest.fixture(scope="session")
def prod(lambda_root) -> AegisStacks:
    if "prod" not in _cache:
        _cache["prod"] = synth(lambda_root, "prod")
    return _cache["prod"]
