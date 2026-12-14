"""Bedrock guardrail, the policy that makes it mandatory, and a model-pinned bedrock-runtime endpoint."""

from __future__ import annotations

from typing import List, Tuple

from aws_cdk import CfnOutput, Stack
from aws_cdk import aws_bedrock as bedrock
from aws_cdk import aws_ec2 as ec2
from aws_cdk import aws_iam as iam
from aws_cdk import aws_kms as kms
from constructs import Construct

from ..config import AegisConfig
from .network import NetworkStack

_PROVIDERS = {"anthropic", "amazon", "meta", "mistral", "cohere", "ai21", "deepseek", "openai", "qwen", "writer"}

ANONYMIZE = ("NAME", "ADDRESS", "PHONE", "EMAIL", "IP_ADDRESS", "MAC_ADDRESS", "USERNAME", "URL",
             "LICENSE_PLATE", "VEHICLE_IDENTIFICATION_NUMBER")
BLOCK = ("AWS_ACCESS_KEY", "AWS_SECRET_KEY", "PASSWORD", "PIN", "CREDIT_DEBIT_CARD_NUMBER",
         "INTERNATIONAL_BANK_ACCOUNT_NUMBER")


def split_model_id(model_id: str) -> Tuple[bool, str]:
    """Return (is_inference_profile, foundation_model_id) for ids like `in.anthropic.claude-sonnet-5`."""
    head, _, rest = model_id.partition(".")
    if head not in _PROVIDERS and rest:
        return True, rest
    return False, model_id


class AiStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, network: NetworkStack,
                 data_key: kms.IKey, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        self.cfg = cfg

        pii = [bedrock.CfnGuardrail.PiiEntityConfigProperty(type=t, action="ANONYMIZE") for t in ANONYMIZE]
        pii += [bedrock.CfnGuardrail.PiiEntityConfigProperty(type=t, action="BLOCK") for t in BLOCK]
        regexes = [
            bedrock.CfnGuardrail.RegexConfigProperty(
                name=r["name"], pattern=r["pattern"], action=r.get("action", "ANONYMIZE"),
                description=r.get("description"))
            for r in cfg.guardrail_regexes
        ]
        self.guardrail = bedrock.CfnGuardrail(
            self, "Guardrail",
            name=f"{cfg.prefix}-assistant",
            description="Catches site data the ai-gateway placeholder vault missed",
            blocked_input_messaging="This request contains data that cannot be sent to the assistant.",
            blocked_outputs_messaging="The assistant answer was withheld because it contained sensitive data.",
            kms_key_arn=data_key.key_arn,
            sensitive_information_policy_config=bedrock.CfnGuardrail.SensitiveInformationPolicyConfigProperty(
                pii_entities_config=pii, regexes_config=regexes or None),
            content_policy_config=bedrock.CfnGuardrail.ContentPolicyConfigProperty(filters_config=[
                bedrock.CfnGuardrail.ContentFilterConfigProperty(type="PROMPT_ATTACK", input_strength="HIGH",
                                                                 output_strength="NONE"),
            ]),
        )
        self.guardrail_version = bedrock.CfnGuardrailVersion(
            self, "GuardrailVersion", guardrail_identifier=self.guardrail.attr_guardrail_id,
            description="Version enforced by IAM")
        self.guardrail_version_arn = f"{self.guardrail.attr_guardrail_arn}:{self.guardrail_version.attr_version}"

        is_profile, fm_id = split_model_id(cfg.bedrock_model_id)
        self.model_resources: List[str] = [
            f"arn:aws:bedrock:{region}::foundation-model/{fm_id}" for region in cfg.bedrock_model_regions]
        if is_profile:
            self.model_resources.insert(
                0, f"arn:aws:bedrock:{self.region}:{self.account}:inference-profile/{cfg.bedrock_model_id}")

        invoke = ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"]
        self.invoke_policy = iam.ManagedPolicy(
            self, "InvokeWithGuardrail",
            description="Bedrock model calls are allowed only with the enforced guardrail version",
            statements=[
                iam.PolicyStatement(
                    sid="InvokePinnedModelWithGuardrail", actions=invoke, resources=self.model_resources,
                    conditions={"StringEquals": {"bedrock:GuardrailIdentifier": self.guardrail_version_arn}}),
                iam.PolicyStatement(
                    sid="DenyWithoutGuardrail", effect=iam.Effect.DENY, actions=invoke, resources=["*"],
                    conditions={"StringNotEquals": {"bedrock:GuardrailIdentifier": self.guardrail_version_arn}}),
                iam.PolicyStatement(
                    sid="ApplyGuardrail", actions=["bedrock:ApplyGuardrail"],
                    resources=[self.guardrail.attr_guardrail_arn]),
            ],
        )
        data_key.grant_decrypt(iam.ServicePrincipal("bedrock.amazonaws.com"))

        self.endpoint = network.add_interface_endpoint(
            self, "bedrock-runtime", ec2.InterfaceVpcEndpointAwsService.BEDROCK_RUNTIME)
        principal_account = {"StringEquals": {"aws:PrincipalAccount": self.account}}
        self.endpoint.add_to_policy(iam.PolicyStatement(
            principals=[iam.AnyPrincipal()], actions=invoke, resources=self.model_resources,
            conditions=principal_account))
        self.endpoint.add_to_policy(iam.PolicyStatement(
            principals=[iam.AnyPrincipal()], actions=["bedrock:ApplyGuardrail"],
            resources=[self.guardrail.attr_guardrail_arn], conditions=principal_account))

        CfnOutput(self, "GuardrailIdOutput", value=self.guardrail.attr_guardrail_id)
        CfnOutput(self, "GuardrailVersionNumber", value=self.guardrail_version.attr_version)

    def environment(self) -> dict:
        return {
            "BEDROCK_MODEL_ID": self.cfg.bedrock_model_id,
            "BEDROCK_GUARDRAIL_ID": self.guardrail.attr_guardrail_id,
            "BEDROCK_GUARDRAIL_VERSION": self.guardrail_version.attr_version,
        }
