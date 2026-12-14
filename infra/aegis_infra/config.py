"""Deployment settings for the Lightsail-based Civic-Aegis stack."""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Optional

from constructs import Node


@dataclass
class AegisConfig:
    account: Optional[str]
    region: str
    prefix: str
    bundle_id: str
    blueprint_id: str
    availability_zone: str
    key_pair: str

    @classmethod
    def from_node(cls, node: Node) -> "AegisConfig":
        region = str(
            node.try_get_context("region")
            or os.environ.get("CDK_DEFAULT_REGION")
            or os.environ.get("AWS_REGION")
            or "us-east-1"
        )
        prefix = str(node.try_get_context("prefix") or "civic-aegis")
        return cls(
            account=node.try_get_context("account") or os.environ.get("CDK_DEFAULT_ACCOUNT"),
            region=region,
            prefix=prefix,
            bundle_id=str(node.try_get_context("bundle_id") or "micro_3_1"),
            blueprint_id=str(node.try_get_context("blueprint_id") or "ubuntu_24_04"),
            availability_zone=str(node.try_get_context("availability_zone") or f"{region}a"),
            key_pair=str(node.try_get_context("key_pair") or "aegis-deploy"),
        )
