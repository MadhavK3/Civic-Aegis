"""Tests for the CDK stacks."""

import aws_cdk as cdk
from aws_cdk.assertions import Template

from aegis_infra.build import build
from aegis_infra.config import AegisConfig


def _synth_template(stack: str = "lightsail") -> Template:
    app = cdk.App(context={"account": "111111111111", "region": "ap-south-1"})
    return Template.from_stack(build(app, AegisConfig.from_node(app.node))[stack])


def test_resources_present():
    template = _synth_template()
    template.resource_count_is("AWS::Lightsail::Instance", 1)
    template.resource_count_is("AWS::Lightsail::StaticIp", 1)
    template.resource_count_is("AWS::Cognito::UserPool", 0)
    template.resource_count_is("AWS::IoT::Policy", 2)
    template.resource_count_is("AWS::IAM::User", 0)


def test_server_stays_small():
    _synth_template().has_resource_properties("AWS::Lightsail::Instance", {"BundleId": "micro_3_1"})


def test_no_expensive_resources():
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


def test_people_register_themselves_and_the_backend_holds_no_secret():
    template = _synth_template("accounts")
    template.has_resource_properties("AWS::Cognito::UserPool", {
        "AdminCreateUserConfig": {"AllowAdminCreateUserOnly": False},
        "AutoVerifiedAttributes": ["email"], "UsernameAttributes": ["email"],
    })
    template.has_resource_properties("AWS::Cognito::UserPoolClient", {
        "GenerateSecret": False, "ExplicitAuthFlows": ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
    })
