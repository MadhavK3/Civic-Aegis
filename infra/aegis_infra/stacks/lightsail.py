"""Lightsail-based single-instance stack (~$5/month) with IoT Core, Cognito, Bedrock, and Pinpoint."""

from __future__ import annotations

from aws_cdk import (
    CfnOutput,
    RemovalPolicy,
    Stack,
    aws_cognito as cognito,
    aws_iam as iam,
    aws_iot as iot,
    aws_lightsail as lightsail,
    aws_secretsmanager as secretsmanager,
)
from constructs import Construct

from aegis_infra.config import AegisConfig


class LightsailAegisStack(Stack):
    """Single ~$5/mo Lightsail instance + IoT Core + Cognito + Bedrock/Pinpoint IAM."""

    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        self.cfg = cfg

        user_data = "\n".join([
            "#!/bin/bash",
            "set -euxo pipefail",
            "fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile",
            "echo '/swapfile none swap sw 0 0' >> /etc/fstab",
            "apt-get update -y",
            "apt-get install -y ca-certificates curl git",
            "curl -fsSL https://get.docker.com | sh",
            "mkdir -p /opt/civic-aegis",
            f"git clone {cfg.repo_url} /opt/civic-aegis || true",
            "cd /opt/civic-aegis",
            f"echo 'DOMAIN_NAME={cfg.domain_name}' > .env",
            "docker compose -f docker-compose.lightsail.yml up -d || true",
        ])

        self.instance = lightsail.CfnInstance(
            self,
            "AegisInstance",
            instance_name=f"{cfg.prefix}-node",
            availability_zone=cfg.availability_zone,
            blueprint_id=cfg.blueprint_id,
            bundle_id=cfg.bundle_id,
            user_data=user_data,
            networking=lightsail.CfnInstance.NetworkingProperty(
                ports=[
                    lightsail.CfnInstance.PortProperty(from_port=22, to_port=22, protocol="tcp"),
                    lightsail.CfnInstance.PortProperty(from_port=80, to_port=80, protocol="tcp"),
                    lightsail.CfnInstance.PortProperty(from_port=443, to_port=443, protocol="tcp"),
                ]
            ),
        )

        self.static_ip = lightsail.CfnStaticIp(
            self,
            "AegisStaticIp",
            static_ip_name=f"{cfg.prefix}-ip",
            attached_to=self.instance.instance_name,
        )
        self.static_ip.add_dependency(self.instance)

        self.user_pool = cognito.UserPool(
            self,
            "AegisUserPool",
            user_pool_name=f"{cfg.prefix}-users",
            self_sign_up_enabled=False,
            sign_in_aliases=cognito.SignInAliases(email=True),
            removal_policy=RemovalPolicy.RETAIN,
        )

        self.user_pool_client = self.user_pool.add_client(
            "AegisWebClient",
            auth_flows=cognito.AuthFlow(user_srp=True, user_password=True),
            generate_secret=False,
        )

        self.iot_rule = iot.CfnTopicRule(
            self,
            "AegisTelemetryRule",
            rule_name=f"{cfg.prefix.replace('-', '_')}_ingest",
            topic_rule_payload=iot.CfnTopicRule.TopicRulePayloadProperty(
                sql="SELECT * FROM 'aegis/+/telemetry'",
                rule_disabled=False,
                actions=[
                    iot.CfnTopicRule.ActionProperty(
                        http=iot.CfnTopicRule.HttpActionProperty(
                            url=f"https://{cfg.domain_name}/api/ingest/iot",
                        )
                    )
                ],
            ),
        )

        self.app_user = iam.User(
            self,
            "LightsailAppUser",
            user_name=f"{cfg.prefix}-lightsail-app",
        )
        self.app_user.add_to_policy(
            iam.PolicyStatement(
                actions=[
                    "bedrock:InvokeModel",
                    "bedrock:InvokeModelWithResponseStream",
                    "sms-voice:SendTextMessage",
                    "sms-voice:SendVoiceMessage",
                ],
                resources=["*"],
            )
        )
        access_key = iam.AccessKey(self, "LightsailAppAccessKey", user=self.app_user)
        self.app_credentials_secret = secretsmanager.Secret(
            self,
            "LightsailAppCredentials",
            secret_name=f"{cfg.prefix}/lightsail-iam",
            secret_string_value=access_key.secret_access_key,
        )

        CfnOutput(self, "StaticIpAddress", value=self.static_ip.attr_ip_address)
        CfnOutput(self, "CognitoUserPoolId", value=self.user_pool.user_pool_id)
        CfnOutput(self, "CognitoClientId", value=self.user_pool_client.user_pool_client_id)
        CfnOutput(self, "AppIamAccessKeyId", value=access_key.access_key_id)
