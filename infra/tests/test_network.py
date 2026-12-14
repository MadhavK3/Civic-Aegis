from __future__ import annotations

import json

from aws_cdk.assertions import Match

from .conftest import synth
from .helpers import props, resources, template

LEAN_ENDPOINTS = {"secretsmanager", "kms", "logs", "pinpoint-sms-voice-v2", "sqs", "kinesis-streams"}


def _endpoint_services(stack):
    names = set()
    for body in resources(stack, "AWS::EC2::VPCEndpoint").values():
        service = json.dumps(props(body)["ServiceName"])
        names.add(service)
    return names


def test_three_tiers_and_flow_logs(stacks):
    net = template(stacks.network)
    net.resource_count_is("AWS::EC2::VPC", 1)
    net.has_resource_properties("AWS::EC2::FlowLog", {"TrafficType": "ALL", "LogDestinationType": "cloud-watch-logs"})
    net.resource_count_is("AWS::EC2::NatGateway", 1)
    net.has_resource_properties("AWS::Route53::HostedZone", {"Name": "aegis.internal.", "VPCs": Match.any_value()})


def test_lean_uses_two_azs_no_firewall_and_single_az_endpoints(lean):
    net = template(lean.network)
    net.resource_count_is("AWS::NetworkFirewall::Firewall", 0)
    subnets = resources(lean.network, "AWS::EC2::Subnet")
    assert len(subnets) == 6  # public, app, data x 2 AZs
    services = " ".join(_endpoint_services(lean.network))
    for name in LEAN_ENDPOINTS:
        assert name in services, name
    assert "ecr.dkr" not in services  # image pulls go through the NAT in lean
    for body in resources(lean.network, "AWS::EC2::VPCEndpoint").values():
        if props(body).get("VpcEndpointType") == "Interface":
            assert len(props(body)["SubnetIds"]) == 1


def test_prod_routes_app_egress_through_network_firewall(prod):
    net = template(prod.network)
    net.resource_count_is("AWS::NetworkFirewall::Firewall", 1)
    net.has_resource_properties("AWS::NetworkFirewall::RuleGroup", {
        "Type": "STATEFUL",
        "RuleGroup": {"RulesSource": {"RulesSourceList": Match.object_like({"GeneratedRulesType": "ALLOWLIST"})}},
    })
    net.has_resource_properties("AWS::NetworkFirewall::FirewallPolicy", {
        "FirewallPolicy": Match.object_like({"StatefulDefaultActions": ["aws:drop_established", "aws:alert_established"]}),
    })
    app_routes = [body for lid, body in resources(prod.network, "AWS::EC2::Route").items()
                  if lid.startswith("Vpcapp") and props(body).get("DestinationCidrBlock") == "0.0.0.0/0"]
    assert len(app_routes) == 3
    for route in app_routes:
        assert "VpcEndpointId" in props(route) and "NatGatewayId" not in props(route)
    services = " ".join(_endpoint_services(prod.network))
    for name in ("ecr.dkr", "ecr.api", "sts", "iot.data"):
        assert name in services


def test_bedrock_endpoint_is_created_by_ai_stack(stacks):
    assert "bedrock-runtime" not in " ".join(_endpoint_services(stacks.network))
    assert "bedrock-runtime" in " ".join(_endpoint_services(stacks.ai))


def test_vpc_cidr_comes_from_context(lambda_root):
    custom = synth(lambda_root, "lean", vpc_cidr="10.99.0.0/16", domain_name="ops.example.internal")
    net = template(custom.network)
    net.has_resource_properties("AWS::EC2::VPC", {"CidrBlock": "10.99.0.0/16"})
    net.has_resource_properties("AWS::Route53::HostedZone", {"Name": "ops.example.internal."})
