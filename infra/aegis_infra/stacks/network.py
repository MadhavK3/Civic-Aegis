"""VPC, egress control, endpoints, security groups and the private DNS zone.

Subnet tiers:
  public   - NAT gateway only; no public IP is ever assigned on launch
  app      - private with egress: ALB, ECS tasks, Lambdas, Client VPN ENIs, endpoints
  data     - isolated: Aurora, Valkey (no route out of the VPC)
  firewall - prod only: Network Firewall endpoint between `app` and the NAT gateway

Security groups of the compute tiers live here. The data stack owns the database and cache
groups and adds their ingress rules itself, so references only ever point data -> network.
"""

from __future__ import annotations

from typing import Dict

from aws_cdk import Fn, Stack
from aws_cdk import aws_ec2 as ec2
from aws_cdk import aws_kms as kms
from aws_cdk import aws_networkfirewall as nfw
from aws_cdk import aws_route53 as route53
from constructs import Construct

from ..common import log_group
from ..config import AegisConfig

# Short endpoint names used in context -> CDK service objects
_ENDPOINTS: Dict[str, ec2.InterfaceVpcEndpointAwsService] = {
    "bedrock-runtime": ec2.InterfaceVpcEndpointAwsService.BEDROCK_RUNTIME,
    "secretsmanager": ec2.InterfaceVpcEndpointAwsService.SECRETS_MANAGER,
    "kms": ec2.InterfaceVpcEndpointAwsService.KMS,
    "logs": ec2.InterfaceVpcEndpointAwsService.CLOUDWATCH_LOGS,
    "monitoring": ec2.InterfaceVpcEndpointAwsService.CLOUDWATCH_MONITORING,
    "sts": ec2.InterfaceVpcEndpointAwsService.STS,
    "ecr.api": ec2.InterfaceVpcEndpointAwsService.ECR,
    "ecr.dkr": ec2.InterfaceVpcEndpointAwsService.ECR_DOCKER,
    "iot.data": ec2.InterfaceVpcEndpointAwsService.IOT_CORE,
    "pinpoint-sms-voice-v2": ec2.InterfaceVpcEndpointAwsService.PINPOINT_SMS_VOICE_V2,
    "sqs": ec2.InterfaceVpcEndpointAwsService.SQS,
    "kinesis-streams": ec2.InterfaceVpcEndpointAwsService.KINESIS_STREAMS,
}

# bedrock-runtime is created by the AI stack, because its endpoint policy pins the model ARN.
AI_OWNED_ENDPOINTS = {"bedrock-runtime"}


class NetworkStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, logs_key: kms.IKey, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        self.cfg = cfg
        use_firewall = bool(cfg.size("network_firewall"))

        subnets = [
            ec2.SubnetConfiguration(name="public", subnet_type=ec2.SubnetType.PUBLIC, cidr_mask=26,
                                    map_public_ip_on_launch=False),
            ec2.SubnetConfiguration(name="app", subnet_type=ec2.SubnetType.PRIVATE_WITH_EGRESS, cidr_mask=20),
            ec2.SubnetConfiguration(name="data", subnet_type=ec2.SubnetType.PRIVATE_ISOLATED, cidr_mask=24),
        ]
        if use_firewall:
            subnets.append(ec2.SubnetConfiguration(name="firewall", subnet_type=ec2.SubnetType.PRIVATE_ISOLATED, cidr_mask=28))

        self.vpc = ec2.Vpc(
            self, "Vpc",
            ip_addresses=ec2.IpAddresses.cidr(cfg.vpc_cidr),
            availability_zones=cfg.azs,
            nat_gateways=1,
            nat_gateway_subnets=ec2.SubnetSelection(subnet_group_name="public", availability_zones=cfg.azs[:1]),
            subnet_configuration=subnets,
            restrict_default_security_group=True,
            enable_dns_hostnames=True,
            enable_dns_support=True,
        )

        self.flow_log_group = log_group(self, "FlowLogs", cfg, logs_key)
        self.vpc.add_flow_log(
            "FlowLog",
            destination=ec2.FlowLogDestination.to_cloud_watch_logs(self.flow_log_group),
            traffic_type=ec2.FlowLogTrafficType.ALL,
        )

        if use_firewall:
            self._egress_firewall(logs_key)

        self._security_groups()

        self.vpc.add_gateway_endpoint("S3", service=ec2.GatewayVpcEndpointAwsService.S3,
                                      subnets=[ec2.SubnetSelection(subnet_group_name="app")])
        self.endpoints: Dict[str, ec2.InterfaceVpcEndpoint] = {}
        for name in cfg.size("interface_endpoints"):
            if name in AI_OWNED_ENDPOINTS:
                continue
            self.endpoints[name] = self.add_interface_endpoint(self, name, _ENDPOINTS[name])

        self.zone = route53.PrivateHostedZone(self, "Zone", zone_name=cfg.domain_name, vpc=self.vpc)

    # ------------------------------------------------------------------
    def endpoint_subnets(self) -> ec2.SubnetSelection:
        count = int(self.cfg.size("interface_endpoint_az_count"))
        return ec2.SubnetSelection(subnet_group_name="app", availability_zones=self.cfg.azs[:count])

    def add_interface_endpoint(self, scope: Construct, name: str, service: ec2.IInterfaceVpcEndpointService,
                               private_dns: bool = True) -> ec2.InterfaceVpcEndpoint:
        construct_id = "Endpoint" + "".join(part.capitalize() for part in name.replace(".", "-").split("-"))
        return ec2.InterfaceVpcEndpoint(
            scope, construct_id,
            vpc=self.vpc,
            service=service,
            subnets=self.endpoint_subnets(),
            security_groups=[self.endpoint_sg],
            private_dns_enabled=private_dns,
            open=False,
        )

    def _security_groups(self) -> None:
        vpc = self.vpc
        port = self.cfg.api_container_port

        def sg(name: str, description: str, outbound: bool = True) -> ec2.SecurityGroup:
            return ec2.SecurityGroup(self, name, vpc=vpc, description=description, allow_all_outbound=outbound)

        self.vpn_sg = sg("VpnSg", "Client VPN endpoint ENIs")
        self.alb_sg = sg("AlbSg", "Internal ALB: 443 from Client VPN only")
        self.api_sg = sg("ApiSg", "ECS api tasks")
        self.ai_sg = sg("AiSg", "ECS ai-gateway tasks")
        self.lambda_sg = sg("LambdaSg", "VPC Lambdas (ingest, calls, auth challenges)")
        self.endpoint_sg = sg("EndpointSg", "Interface VPC endpoints", outbound=False)

        self.alb_sg.add_ingress_rule(self.vpn_sg, ec2.Port.tcp(443), "HTTPS from Client VPN")
        self.api_sg.add_ingress_rule(self.alb_sg, ec2.Port.tcp(port), "api from ALB")
        self.ai_sg.add_ingress_rule(self.api_sg, ec2.Port.tcp(port), "ai-gateway from api")

        self.endpoint_sg.add_ingress_rule(ec2.Peer.ipv4(self.cfg.vpc_cidr), ec2.Port.tcp(443), "AWS APIs from inside the VPC")

    def _egress_firewall(self, logs_key: kms.IKey) -> None:
        """Route app-subnet egress through one Network Firewall endpoint before the NAT gateway.

        app subnets   0.0.0.0/0 -> firewall endpoint
        firewall      0.0.0.0/0 -> NAT gateway
        public (NAT)  app CIDRs -> firewall endpoint (symmetric return path)
        One endpoint in the NAT's AZ keeps cost to a single firewall-hour.
        """
        cfg = self.cfg
        rule_group = nfw.CfnRuleGroup(
            self, "EgressAllowList",
            capacity=100,
            rule_group_name=f"{cfg.prefix}-egress-allow",
            type="STATEFUL",
            rule_group=nfw.CfnRuleGroup.RuleGroupProperty(
                rules_source=nfw.CfnRuleGroup.RulesSourceProperty(
                    rules_source_list=nfw.CfnRuleGroup.RulesSourceListProperty(
                        generated_rules_type="ALLOWLIST",
                        target_types=["TLS_SNI", "HTTP_HOST"],
                        targets=cfg.egress_allowed_domains,
                    )),
                stateful_rule_options=nfw.CfnRuleGroup.StatefulRuleOptionsProperty(rule_order="STRICT_ORDER"),
            ),
        )
        policy = nfw.CfnFirewallPolicy(
            self, "EgressPolicy",
            firewall_policy_name=f"{cfg.prefix}-egress",
            firewall_policy=nfw.CfnFirewallPolicy.FirewallPolicyProperty(
                stateless_default_actions=["aws:forward_to_sfe"],
                stateless_fragment_default_actions=["aws:forward_to_sfe"],
                stateful_engine_options=nfw.CfnFirewallPolicy.StatefulEngineOptionsProperty(rule_order="STRICT_ORDER"),
                stateful_default_actions=["aws:drop_established", "aws:alert_established"],
                stateful_rule_group_references=[nfw.CfnFirewallPolicy.StatefulRuleGroupReferenceProperty(
                    resource_arn=rule_group.attr_rule_group_arn, priority=10)],
            ),
        )
        fw_subnet = self.vpc.select_subnets(subnet_group_name="firewall").subnets[0]
        self.firewall = nfw.CfnFirewall(
            self, "EgressFirewall",
            firewall_name=f"{cfg.prefix}-egress",
            firewall_policy_arn=policy.attr_firewall_policy_arn,
            vpc_id=self.vpc.vpc_id,
            subnet_mappings=[nfw.CfnFirewall.SubnetMappingProperty(subnet_id=fw_subnet.subnet_id)],
            delete_protection=True,
        )
        fw_logs = log_group(self, "FirewallLogs", cfg, logs_key)
        nfw.CfnLoggingConfiguration(
            self, "FirewallLogging",
            firewall_arn=self.firewall.attr_firewall_arn,
            logging_configuration=nfw.CfnLoggingConfiguration.LoggingConfigurationProperty(log_destination_configs=[
                nfw.CfnLoggingConfiguration.LogDestinationConfigProperty(
                    log_destination_type="CloudWatchLogs", log_type=kind,
                    log_destination={"logGroup": fw_logs.log_group_name})
                for kind in ("ALERT", "FLOW")
            ]),
        )
        # attr_endpoint_ids looks like ["ap-south-1a:vpce-0123..."]; there is exactly one mapping.
        endpoint_id = Fn.select(1, Fn.split(":", Fn.select(0, self.firewall.attr_endpoint_ids)))

        public = self.vpc.select_subnets(subnet_group_name="public", availability_zones=cfg.azs[:1]).subnets[0]
        nat = public.node.find_child("NATGateway")
        ec2.CfnRoute(self, "FirewallToNat", route_table_id=fw_subnet.route_table.route_table_id,
                     destination_cidr_block="0.0.0.0/0", nat_gateway_id=nat.ref)

        for index, subnet in enumerate(self.vpc.select_subnets(subnet_group_name="app").subnets):
            default_route = subnet.node.find_child("DefaultRoute")
            default_route.add_property_deletion_override("NatGatewayId")
            default_route.add_property_override("VpcEndpointId", endpoint_id)
            default_route.node.add_dependency(self.firewall)
            ec2.CfnRoute(self, f"ReturnViaFirewall{index}", route_table_id=public.route_table.route_table_id,
                         destination_cidr_block=subnet.ipv4_cidr_block, vpc_endpoint_id=endpoint_id)

