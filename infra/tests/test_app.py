from __future__ import annotations

import json

from aws_cdk.assertions import Match

from .helpers import props, resources, template


def test_alb_internal_https_only_with_waf(stacks):
    t = template(stacks.app)
    t.has_resource_properties("AWS::ElasticLoadBalancingV2::LoadBalancer", {
        "Scheme": "internal",
        "LoadBalancerAttributes": Match.array_with([
            {"Key": "routing.http.drop_invalid_header_fields.enabled", "Value": "true"},
            {"Key": "access_logs.s3.enabled", "Value": "true"},
        ]),
    })
    listeners = [props(b) for b in resources(stacks.app, "AWS::ElasticLoadBalancingV2::Listener").values()]
    assert [(listener["Port"], listener["Protocol"]) for listener in listeners] == [(443, "HTTPS")]
    t.resource_count_is("AWS::WAFv2::WebACLAssociation", 1)
    t.has_resource_properties("AWS::WAFv2::WebACL", {"Scope": "REGIONAL", "Rules": Match.array_with([
        Match.object_like({"Name": "RatePerIp"})])})


def test_every_listener_rule_authenticates_with_cognito_first(stacks):
    rules = [props(b) for b in resources(stacks.app, "AWS::ElasticLoadBalancingV2::ListenerRule").values()]
    assert len(rules) == 3
    for rule in rules:
        first = sorted(rule["Actions"], key=lambda a: a["Order"])[0]
        assert first["Type"] == "authenticate-cognito"
        assert first["AuthenticateCognitoConfig"]["OnUnauthenticatedRequest"] == "authenticate"


def test_alb_reachable_only_from_vpn_security_group(stacks):
    groups = resources(stacks.network, "AWS::EC2::SecurityGroup")
    alb_id = next(lid for lid in groups if lid.startswith("AlbSg"))
    assert "SecurityGroupIngress" not in props(groups[alb_id])
    rules = [props(r) for r in resources(stacks.network, "AWS::EC2::SecurityGroupIngress").values()
             if alb_id in json.dumps(r["Properties"]["GroupId"])]
    assert len(rules) == 1
    assert rules[0]["FromPort"] == 443 and rules[0]["ToPort"] == 443
    assert "VpnSg" in json.dumps(rules[0]["SourceSecurityGroupId"])


def test_web_bucket_readable_only_through_vpc_endpoint(stacks):
    policies = [props(p) for p in resources(stacks.app, "AWS::S3::BucketPolicy").values()]
    text = json.dumps(policies)
    assert "aws:SourceVpce" in text
    template(stacks.app).has_resource_properties("AWS::EC2::VPCEndpoint", {
        "VpcEndpointType": "Interface", "PrivateDnsEnabled": False})


def test_lean_runs_one_small_api_service_with_bedrock(lean):
    t = template(lean.app)
    t.resource_count_is("AWS::ECS::Service", 1)
    t.has_resource_properties("AWS::ECS::TaskDefinition", {"Cpu": "256", "Memory": "512"})
    t.has_resource_properties("AWS::ApplicationAutoScaling::ScalableTarget", {"MinCapacity": 1, "MaxCapacity": 4})
    task = props(next(iter(resources(lean.app, "AWS::ECS::TaskDefinition").values())))
    env = {e["Name"] for e in task["ContainerDefinitions"][0]["Environment"]}
    assert {"BEDROCK_GUARDRAIL_ID", "BEDROCK_MODEL_ID", "DB_HOST", "VALKEY_HOST", "ALB_ARN"} <= env


def test_prod_runs_separate_ai_gateway(prod):
    t = template(prod.app)
    t.resource_count_is("AWS::ECS::Service", 2)
    t.has_resource_properties("AWS::ApplicationAutoScaling::ScalableTarget", {"MinCapacity": 2, "MaxCapacity": 10})
    t.resource_count_is("AWS::ServiceDiscovery::PrivateDnsNamespace", 1)


def test_private_dns_alias_to_alb(stacks):
    template(stacks.app).has_resource_properties("AWS::Route53::RecordSet", {
        "Name": "aegis.internal.", "Type": "A", "AliasTarget": Match.any_value()})


def test_ecr_repositories_scan_and_are_immutable(stacks):
    t = template(stacks.registry)
    t.resource_count_is("AWS::ECR::Repository", 3)
    t.all_resources_properties("AWS::ECR::Repository", {
        "ImageScanningConfiguration": {"ScanOnPush": True},
        "ImageTagMutability": "IMMUTABLE",
        "EncryptionConfiguration": Match.object_like({"EncryptionType": "KMS"}),
    })
