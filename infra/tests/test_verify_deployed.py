"""verify_deployed.py against stubbed AWS responses (no network, no credentials)."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import boto3
import pytest
from botocore.stub import ANY, Stubber

import sys

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "verify_deployed.py"
spec = importlib.util.spec_from_file_location("verify_deployed", SCRIPT)
verify = importlib.util.module_from_spec(spec)
sys.modules["verify_deployed"] = verify
spec.loader.exec_module(verify)

VPC = "vpc-0123456789abcdef0"


@pytest.fixture()
def session():
    return boto3.session.Session(aws_access_key_id="x", aws_secret_access_key="x", region_name="ap-south-1")


def make(session, *names):
    clients = {n: session.client(n) for n in names}
    stubs = {n: Stubber(c) for n, c in clients.items()}
    return verify.Verifier(session, "aegis", clients=clients), stubs


def by_name(results):
    return {r.name: r.ok for r in results}


def stub_vpc(stub):
    stub.add_response("describe_vpcs", {"Vpcs": [{"VpcId": VPC}]},
                      {"Filters": [{"Name": "tag:project", "Values": ["aegis"]}]})


def test_network_pass(session):
    verifier, stubs = make(session, "ec2")
    ec2 = stubs["ec2"]
    stub_vpc(ec2)
    ec2.add_response("describe_subnets", {"Subnets": [{"SubnetId": "subnet-1", "MapPublicIpOnLaunch": False}]})
    ec2.add_response("describe_flow_logs", {"FlowLogs": [{"FlowLogStatus": "ACTIVE"}]})
    ec2.add_response("describe_vpc_endpoints", {"VpcEndpoints": [
        {"ServiceName": f"com.amazonaws.ap-south-1.{n}", "State": "available"}
        for n in ("s3", "secretsmanager", "kms", "logs")]})
    ec2.add_response("describe_security_groups", {"SecurityGroups": [{"GroupId": "sg-1", "IpPermissions": [
        {"IpProtocol": "tcp", "FromPort": 443, "ToPort": 443, "UserIdGroupPairs": [{"GroupId": "sg-2"}]}]}]})
    with ec2:
        results = verifier.run(["network"])
    assert all(r.ok for r in results), [r for r in results if not r.ok]


def test_network_flags_internet_ingress_and_public_subnet(session):
    verifier, stubs = make(session, "ec2")
    ec2 = stubs["ec2"]
    stub_vpc(ec2)
    ec2.add_response("describe_subnets", {"Subnets": [{"SubnetId": "subnet-1", "MapPublicIpOnLaunch": True}]})
    ec2.add_response("describe_flow_logs", {"FlowLogs": []})
    ec2.add_response("describe_vpc_endpoints", {"VpcEndpoints": []})
    ec2.add_response("describe_security_groups", {"SecurityGroups": [{"GroupId": "sg-bad", "IpPermissions": [
        {"IpProtocol": "tcp", "FromPort": 22, "ToPort": 22, "IpRanges": [{"CidrIp": "0.0.0.0/0"}]}]}]})
    with ec2:
        results = by_name(verifier.run(["network"]))
    assert results["No subnet assigns public IPs"] is False
    assert results["No security group ingress from the internet"] is False
    assert results["VPC flow logs active"] is False
    assert results["VPC endpoint kms"] is False


def test_data_detects_public_instance(session):
    verifier, stubs = make(session, "rds", "elasticache")
    rds = stubs["rds"]
    rds.add_response("describe_db_clusters", {"DBClusters": [{
        "StorageEncrypted": True, "KmsKeyId": "arn:key", "DeletionProtection": True,
        "IAMDatabaseAuthenticationEnabled": True, "DBClusterMembers": [{"DBInstanceIdentifier": "w"}]}]},
        {"DBClusterIdentifier": "aegis-aurora"})
    rds.add_response("describe_db_instances", {"DBInstances": [{"PubliclyAccessible": True}]},
                     {"DBInstanceIdentifier": "w"})
    stubs["elasticache"].add_response("describe_serverless_caches", {"ServerlessCaches": [
        {"KmsKeyId": "arn:key", "UserGroupId": "aegis-users"}]}, {"ServerlessCacheName": "aegis-state"})
    with rds, stubs["elasticache"]:
        results = by_name(verifier.run(["data"]))
    assert results["No Aurora instance publicly accessible"] is False
    assert results["Aurora deletion protection"] is True
    assert results["Valkey serverless with KMS and user group"] is True


def test_auth_requires_mfa(session):
    verifier, stubs = make(session, "cognito-idp")
    idp = stubs["cognito-idp"]
    idp.add_response("list_user_pools", {"UserPools": [{"Id": "ap-south-1_abc", "Name": "aegis-users"}]},
                     {"MaxResults": 60})
    idp.add_response("describe_user_pool", {"UserPool": {
        "MfaConfiguration": "OPTIONAL", "AdminCreateUserConfig": {"AllowAdminCreateUserOnly": True},
        "LambdaConfig": {
            "DefineAuthChallenge": "arn:aws:lambda:ap-south-1:111111111111:function:define",
            "CreateAuthChallenge": "arn:aws:lambda:ap-south-1:111111111111:function:create",
            "VerifyAuthChallengeResponse": "arn:aws:lambda:ap-south-1:111111111111:function:verify",
        }}},
        {"UserPoolId": "ap-south-1_abc"})
    with idp:
        results = by_name(verifier.run(["auth"]))
    assert results["MFA required"] is False
    assert results["Self sign-up disabled"] is True
    assert results["WebAuthn custom challenge triggers"] is True


def test_app_flags_internet_facing_alb(session):
    verifier, stubs = make(session, "ec2", "elbv2", "wafv2")
    stub_vpc(stubs["ec2"])
    arn = "arn:aws:elasticloadbalancing:ap-south-1:111111111111:loadbalancer/app/x/1"
    stubs["elbv2"].add_response("describe_load_balancers", {"LoadBalancers": [
        {"LoadBalancerArn": arn, "LoadBalancerName": "x", "Scheme": "internet-facing", "VpcId": VPC}]}, {})
    stubs["wafv2"].add_response("get_web_acl_for_resource", {}, {"ResourceArn": arn})
    with stubs["ec2"], stubs["elbv2"], stubs["wafv2"]:
        results = by_name(verifier.run(["app"]))
    assert results["Every load balancer is internal"] is False
    assert results["WAF on x"] is False


def test_vpn_checks(session):
    verifier, stubs = make(session, "ec2")
    ec2 = stubs["ec2"]
    ec2.add_response("describe_client_vpn_endpoints", {"ClientVpnEndpoints": [{
        "VpcId": VPC, "SplitTunnel": True, "ConnectionLogOptions": {"Enabled": True},
        "AuthenticationOptions": [{"Type": "certificate-authentication"}, {"Type": "federated-authentication"}]}]}, {})
    stub_vpc(ec2)
    with ec2:
        results = verifier.run(["vpn"])
    assert all(r.ok for r in results)


def test_ai_endpoint_policy_must_not_be_wildcard(session):
    verifier, stubs = make(session, "bedrock", "ec2")
    br = stubs["bedrock"]
    br.add_response("list_guardrails", {"guardrails": [{
        "id": "g1", "arn": "arn:aws:bedrock:ap-south-1:111111111111:guardrail/g1", "status": "READY",
        "name": "aegis-assistant", "version": "1", "createdAt": "2026-01-01T00:00:00Z", "updatedAt": "2026-01-01T00:00:00Z"}]}, {})
    br.add_response("get_model_invocation_logging_configuration", {}, {})
    stub_vpc(stubs["ec2"])
    open_policy = json.dumps({"Statement": [{"Effect": "Allow", "Principal": "*", "Action": "*", "Resource": "*"}]})
    stubs["ec2"].add_response("describe_vpc_endpoints", {"VpcEndpoints": [
        {"ServiceName": "com.amazonaws.ap-south-1.bedrock-runtime", "PolicyDocument": open_policy}]})
    with br, stubs["ec2"]:
        results = by_name(verifier.run(["ai"]))
    assert results["Bedrock guardrail exists"] is True
    assert results["Model invocation logging off"] is True
    assert results["bedrock-runtime endpoint with a restrictive policy"] is False


def test_errors_become_failed_checks(session):
    verifier, stubs = make(session, "kinesis")
    stubs["kinesis"].add_client_error("describe_stream_summary", "ResourceNotFoundException")
    with stubs["kinesis"]:
        results = verifier.run(["ingest"])
    assert [r.ok for r in results] == [False]


def test_main_exit_code(monkeypatch):
    class Fake:
        STAGES = verify.Verifier.STAGES

        def __init__(self, *a, **k):
            pass

        def run(self, stages):
            return [verify.Result("app", "x", False)]

    monkeypatch.setattr(verify, "Verifier", Fake)
    monkeypatch.setattr(verify.boto3.session, "Session", lambda **k: None)
    assert verify.main(["--stage", "app"]) == 1
