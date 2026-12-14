"""Assemble the Civic-Aegis CDK application: accounts and the Lightsail server."""

from __future__ import annotations

import aws_cdk as cdk

from aegis_infra.config import AegisConfig
from aegis_infra.stacks.accounts import AccountsStack
from aegis_infra.stacks.lightsail import LightsailAegisStack

def build(app: cdk.App, cfg: AegisConfig) -> dict[str, cdk.Stack]:
    env = cdk.Environment(account=cfg.account, region=cfg.region) if cfg.account else None
    return {
        "accounts": AccountsStack(app, f"{cfg.prefix}-accounts", cfg=cfg, env=env),
        "lightsail": LightsailAegisStack(app, f"{cfg.prefix}-lightsail", cfg=cfg, env=env),
    }
