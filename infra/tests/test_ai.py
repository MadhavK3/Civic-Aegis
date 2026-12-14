from __future__ import annotations

import json

from aegis_infra.stacks.ai import split_model_id

from .helpers import props, resources, template


def test_split_model_id():
    assert split_model_id("in.anthropic.claude-sonnet-5") == (True, "anthropic.claude-sonnet-5")
    assert split_model_id("anthropic.claude-sonnet-5") == (False, "anthropic.claude-sonnet-5")


def test_guardrail_filters_sensitive_information(stacks):
    guardrail = props(next(iter(resources(stacks.ai, "AWS::Bedrock::Guardrail").values())))
    pii = {e["Type"]: e["Action"] for e in guardrail["SensitiveInformationPolicyConfig"]["PiiEntitiesConfig"]}
    for kind in ("NAME", "ADDRESS", "PHONE", "EMAIL"):
        assert pii[kind] == "ANONYMIZE"
    assert pii["PASSWORD"] == "BLOCK"
    regexes = {r["Name"] for r in guardrail["SensitiveInformationPolicyConfig"]["RegexesConfig"]}
    assert {"uuid", "coordinates"} <= regexes
    assert "KmsKeyArn" in guardrail
    template(stacks.ai).resource_count_is("AWS::Bedrock::GuardrailVersion", 1)


def test_invoke_policy_requires_the_guardrail(stacks):
    policy = props(next(iter(resources(stacks.ai, "AWS::IAM::ManagedPolicy").values())))["PolicyDocument"]
    allow = next(s for s in policy["Statement"] if s.get("Sid") == "InvokePinnedModelWithGuardrail")
    deny = next(s for s in policy["Statement"] if s.get("Sid") == "DenyWithoutGuardrail")
    assert "bedrock:GuardrailIdentifier" in allow["Condition"]["StringEquals"]
    assert deny["Effect"] == "Deny"
    assert "bedrock:GuardrailIdentifier" in deny["Condition"]["StringNotEquals"]
    resources_text = json.dumps(allow["Resource"])
    assert "inference-profile/in.anthropic.claude-sonnet-5" in resources_text
    assert "foundation-model/anthropic.claude-sonnet-5" in resources_text
    assert "foundation-model/*" not in resources_text


def test_bedrock_endpoint_policy_pinned_to_model(stacks):
    endpoint = props(next(iter(resources(stacks.ai, "AWS::EC2::VPCEndpoint").values())))
    assert endpoint["PrivateDnsEnabled"] is True
    statements = endpoint["PolicyDocument"]["Statement"]
    invoke = next(s for s in statements if "bedrock:InvokeModel" in s["Action"])
    text = json.dumps(invoke["Resource"])
    assert "claude-sonnet-5" in text and "*" not in text.replace("arn:aws:bedrock:", "")


def test_model_invocation_logging_not_configured(stacks):
    for stack in stacks.all().values():
        template(stack).resource_count_is("AWS::Bedrock::ModelInvocationLoggingConfiguration", 0)
