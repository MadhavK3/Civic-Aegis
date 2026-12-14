"""One small Lightsail server and the AWS IoT Core access rules."""

from __future__ import annotations

from aws_cdk import CfnOutput, Stack, aws_iot as iot, aws_lightsail as lightsail
from constructs import Construct

from aegis_infra.config import AegisConfig

# The application is copied to the server by scripts/deploy.py; this only prepares the machine
USER_DATA = "\n".join([
    "#!/bin/bash",
    "set -eux",
    "fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile",
    "echo '/swapfile none swap sw 0 0' >> /etc/fstab",
    "curl -fsSL https://get.docker.com | sh",
    "mkdir -p /opt/civic-aegis && chown ubuntu:ubuntu /opt/civic-aegis",
    "sed -i 's/^#*PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config && systemctl restart ssh || true",
])


class LightsailAegisStack(Stack):

    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        instance = lightsail.CfnInstance(
            self,
            "AegisInstance",
            instance_name=f"{cfg.prefix}-web",
            availability_zone=cfg.availability_zone,
            blueprint_id=cfg.blueprint_id,
            bundle_id=cfg.bundle_id,
            key_pair_name=cfg.key_pair,
            user_data=USER_DATA,
            networking=lightsail.CfnInstance.NetworkingProperty(
                ports=[lightsail.CfnInstance.PortProperty(from_port=p, to_port=p, protocol="tcp") for p in (22, 80, 443)]
            ),
        )
        static_ip = lightsail.CfnStaticIp(
            self, "AegisStaticIp", static_ip_name=f"{cfg.prefix}-ip", attached_to=instance.instance_name
        )
        static_ip.add_dependency(instance)

        arn = f"arn:aws:iot:{self.region}:{self.account}"
        telemetry = "civic-aegis/poles/*/telemetry"
        self._iot_policy("ServerPolicy", f"{cfg.prefix}-server", [
            ("iot:Connect", f"{arn}:client/{cfg.prefix}-server"),
            ("iot:Subscribe", f"{arn}:topicfilter/civic-aegis/poles/+/telemetry"),
            ("iot:Subscribe", f"{arn}:topicfilter/telemetry/#"),
            ("iot:Receive", f"{arn}:topic/{telemetry}"),
            ("iot:Publish", f"{arn}:topic/civic-aegis/poles/*/alerts"),
        ])
        # A gateway laptop may only send readings
        self._iot_policy("GatewayPolicy", f"{cfg.prefix}-gateway", [
            ("iot:Connect", f"{arn}:client/{cfg.prefix}-gateway*"),
            ("iot:Publish", f"{arn}:topic/{telemetry}"),
        ])

        CfnOutput(self, "StaticIpAddress", value=static_ip.attr_ip_address)

    def _iot_policy(self, construct_id: str, name: str, grants):
        iot.CfnPolicy(self, construct_id, policy_name=name, policy_document={
            "Version": "2012-10-17",
            "Statement": [{"Effect": "Allow", "Action": action, "Resource": resource} for action, resource in grants],
        })
