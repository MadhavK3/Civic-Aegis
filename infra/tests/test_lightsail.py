"""Tests for the Lightsail-only Civic-Aegis CDK stack."""

import aws_cdk as cdk
from aws_cdk.assertions import Template

from aegis_infra.build import build
from aegis_infra.config import AegisConfig


def _synth_template() -> Template:
    app = cdk.App(context={"account": "742435394268", "region": "ap-south-1", "domain_name": "aegis.example.com"})
    stack = build(app, AegisConfig.from_node(app.node))
    return Template.from_stack(stack)


def test_lightsail_resources_present():
    template = _synth_template()
    template.resource_count_is("AWS::Lightsail::Instance", 1)
    template.resource_count_is("AWS::Lightsail::StaticIp", 1)
    template.resource_count_is("AWS::Cognito::UserPool", 1)
    template.resource_count_is("AWS::IoT::TopicRule", 1)
    template.resource_count_is("AWS::IAM::User", 1)


def test_lightsail_bundle_is_nano_5_dollar():
    template = _synth_template()
    template.has_resource_properties("AWS::Lightsail::Instance", {
        "BundleId": "nano_3_0",
        "BlueprintId": "ubuntu_24_04",
    })


def test_no_expensive_legacy_resources():
    template = _synth_template()
    for resource_type in (
        "AWS::EC2::VPC",
        "AWS::EC2::ClientVpnEndpoint",
        "AWS::ElasticLoadBalancingV2::LoadBalancer",
        "AWS::RDS::DBCluster",
        "AWS::ElastiCache::ServerlessCache",
        "AWS::Kinesis::Stream",
    ):
        template.resource_count_is(resource_type, 0)
