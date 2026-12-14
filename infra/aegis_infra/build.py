"""Assemble the Lightsail-only Civic-Aegis CDK application."""

from __future__ import annotations

import aws_cdk as cdk

from aegis_infra.config import AegisConfig
from aegis_infra.stacks.lightsail import LightsailAegisStack


def build(app: cdk.App, cfg: AegisConfig) -> LightsailAegisStack:
    env = cdk.Environment(account=cfg.account, region=cfg.region) if cfg.account else None
    return LightsailAegisStack(app, f"{cfg.prefix}-lightsail", cfg=cfg, env=env)
