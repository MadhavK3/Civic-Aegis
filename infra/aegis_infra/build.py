"""Wires the stacks together. Shared by app.py and the tests."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Optional

import aws_cdk as cdk
from cdk_nag import AwsSolutionsChecks

from .config import AegisConfig
from .stacks.ai import AiStack
from .stacks.app import AppStack
from .stacks.auth import AuthStack
from .stacks.data import DataStack
from .stacks.ingest import IngestStack
from .stacks.network import NetworkStack
from .stacks.notify import NotifyStack
from .stacks.observability import ObservabilityStack
from .stacks.registry import RegistryStack
from .stacks.security import SecurityStack
from .stacks.vpn import VpnStack


@dataclass
class AegisStacks:
    security: SecurityStack
    network: NetworkStack
    data: DataStack
    registry: RegistryStack
    auth: AuthStack
    ai: AiStack
    notify: NotifyStack
    ingest: IngestStack
    app: AppStack
    observability: ObservabilityStack
    vpn: Optional[VpnStack]

    def all(self) -> Dict[str, cdk.Stack]:
        return {name: stack for name, stack in vars(self).items() if stack is not None}


def build(app: cdk.App, cfg: Optional[AegisConfig] = None, *, nag: bool = True) -> AegisStacks:
    cfg = cfg or AegisConfig.from_node(app.node)
    env = cdk.Environment(account=cfg.account, region=cfg.region)
    p = cfg.prefix.capitalize()

    def name(layer: str) -> str:
        return f"{p}-{layer}"

    kw = dict(env=env)
    security = SecurityStack(app, name("security"), cfg=cfg, **kw)
    network = NetworkStack(app, name("network"), cfg=cfg, logs_key=security.logs_key, **kw)
    data = DataStack(app, name("data"), cfg=cfg, network=network, data_key=security.data_key,
                     logs_key=security.logs_key, **kw)
    registry = RegistryStack(app, name("registry"), cfg=cfg, storage_key=security.storage_key, **kw)
    auth = AuthStack(app, name("auth"), cfg=cfg, network=network, data=data, logs_key=security.logs_key, **kw)
    ai = AiStack(app, name("ai"), cfg=cfg, network=network, data_key=security.data_key, **kw)
    notify = NotifyStack(app, name("notify"), cfg=cfg, network=network, data=data,
                         messaging_key=security.messaging_key, data_key=security.data_key,
                         logs_key=security.logs_key, **kw)
    ingest = IngestStack(app, name("ingest"), cfg=cfg, network=network, data=data, notify=notify,
                         worker_repository=registry.repositories["ingest-worker"],
                         messaging_key=security.messaging_key, storage_key=security.storage_key,
                         logs_key=security.logs_key, **kw)
    app_stack = AppStack(app, name("app"), cfg=cfg, network=network, data=data, auth=auth, ai=ai,
                         repositories=registry.repositories, data_key=security.data_key,
                         logs_key=security.logs_key, **kw)
    observability = ObservabilityStack(app, name("observability"), cfg=cfg, app=app_stack, data=data,
                                       ingest=ingest, notify=notify, messaging_key=security.messaging_key, **kw)
    vpn = None
    if cfg.vpn_enabled:
        vpn = VpnStack(app, name("vpn"), cfg=cfg, network=network, logs_key=security.logs_key, **kw)

    stacks = AegisStacks(security, network, data, registry, auth, ai, notify, ingest, app_stack, observability, vpn)
    for stack in stacks.all().values():
        cdk.Tags.of(stack).add("project", cfg.prefix)
        cdk.Tags.of(stack).add("profile", cfg.profile)
    if nag:
        cdk.Aspects.of(app).add(AwsSolutionsChecks(verbose=True))
    return stacks
