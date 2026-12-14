"""ECR repositories. A stack of its own so images can be pushed before the services that run them exist."""

from __future__ import annotations

from typing import Dict

from aws_cdk import RemovalPolicy, Stack
from aws_cdk import aws_ecr as ecr
from aws_cdk import aws_kms as kms
from constructs import Construct

from ..config import AegisConfig

REPOSITORIES = ("api", "ai-gateway", "ingest-worker")


class RegistryStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, storage_key: kms.IKey, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        self.repositories: Dict[str, ecr.Repository] = {}
        for name in REPOSITORIES:
            self.repositories[name] = ecr.Repository(
                self, name.title().replace("-", ""),
                repository_name=f"{cfg.prefix}/{name}",
                encryption=ecr.RepositoryEncryption.KMS,
                encryption_key=storage_key,
                image_scan_on_push=True,
                image_tag_mutability=ecr.TagMutability.IMMUTABLE,
                lifecycle_rules=[ecr.LifecycleRule(max_image_count=30, description="Keep the last 30 images")],
                removal_policy=RemovalPolicy.RETAIN,
            )
