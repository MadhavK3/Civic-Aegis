from __future__ import annotations

from typing import Any, Dict, Iterator, Tuple

from aws_cdk import Stack
from aws_cdk.assertions import Template

_templates: Dict[int, Template] = {}


def template(stack: Stack) -> Template:
    key = id(stack)
    if key not in _templates:
        _templates[key] = Template.from_stack(stack)
    return _templates[key]


def resources(stack: Stack, kind: str) -> Dict[str, Dict[str, Any]]:
    return template(stack).find_resources(kind)


def all_resources(stacks, kind: str) -> Iterator[Tuple[str, str, Dict[str, Any]]]:
    for name, stack in stacks.all().items():
        for logical_id, body in resources(stack, kind).items():
            yield name, logical_id, body


def props(body: Dict[str, Any]) -> Dict[str, Any]:
    return body.get("Properties", {})


def is_cdk_provider(logical_id: str) -> bool:
    """Lambdas CDK adds for its own custom resources (AwsCustomResource, log retention, ...)."""
    return logical_id.startswith(("AWS679f53fac002430cb0da5b7982bd2287", "CustomS3AutoDeleteObjects",
                                  "CustomVpcRestrictDefaultSG", "LogRetention", "CustomCDKBucketDeployment",
                                  "AWSCDKCfnUtilsProvider"))
