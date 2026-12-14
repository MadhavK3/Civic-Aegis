"""AWS Client VPN: mutual TLS plus SAML, split tunnel, access limited to one IdP group."""

from __future__ import annotations

from aws_cdk import CfnOutput, Stack
from aws_cdk import aws_ec2 as ec2
from aws_cdk import aws_iam as iam
from aws_cdk import aws_kms as kms
from constructs import Construct

from ..common import log_group
from ..config import AegisConfig
from .network import NetworkStack


class VpnStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, network: NetworkStack,
                 logs_key: kms.IKey, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        count = int(cfg.size("vpn_subnet_count"))
        use_saml = bool(cfg.vpn_saml_provider_arn)
        endpoint_kwargs: dict = {
            "vpc": network.vpc,
            "description": f"{cfg.prefix} operators",
            "cidr": cfg.vpn_client_cidr,
            "server_certificate_arn": cfg.vpn_server_certificate_arn,
            "client_certificate_arn": cfg.vpn_client_root_certificate_arn,
            "split_tunnel": True,
            "dns_servers": [cfg.vpc_resolver_ip],
            "security_groups": [network.vpn_sg],
            "vpc_subnets": ec2.SubnetSelection(subnet_group_name="app", availability_zones=cfg.azs[:count]),
            "authorize_all_users_to_vpc_cidr": not use_saml,
            "logging": True,
            "log_group": log_group(self, "ConnectionLogs", cfg, logs_key),
            "session_timeout": ec2.ClientVpnSessionTimeout.EIGHT_HOURS,
            "disconnect_on_session_timeout": True,
            "self_service_portal": False,
        }
        if use_saml:
            saml = iam.SamlProvider.from_saml_provider_arn(self, "Saml", cfg.vpn_saml_provider_arn)
            endpoint_kwargs["user_based_authentication"] = ec2.ClientVpnUserBasedAuthentication.federated(saml)
        self.endpoint = ec2.ClientVpnEndpoint(self, "ClientVpn", **endpoint_kwargs)
        if use_saml:
            self.endpoint.add_authorization_rule(
                "Operators",
                cidr=cfg.vpc_cidr,
                group_id=cfg.vpn_authorized_group_id,
                description="Only the IdP operators group may reach the VPC",
            )
        CfnOutput(self, "ClientVpnEndpointId", value=self.endpoint.endpoint_id)
