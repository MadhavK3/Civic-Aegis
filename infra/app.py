#!/usr/bin/env python3
"""CDK entry point. Settings come from cdk.json context and `-c key=value` (see README.md)."""

import os

import aws_cdk as cdk

from aegis_infra.build import build
from aegis_infra.config import AegisConfig

app = cdk.App()
if not app.node.try_get_context("account") and os.getenv("CDK_DEFAULT_ACCOUNT"):
    app.node.set_context("account", os.environ["CDK_DEFAULT_ACCOUNT"])
build(app, AegisConfig.from_node(app.node))
app.synth()
