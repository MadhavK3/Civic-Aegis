"""Security properties that must hold in every stack and both profiles."""

from __future__ import annotations

from aws_cdk.assertions import Annotations, Match

from .helpers import all_resources, is_cdk_provider, props, resources

# Buckets that by AWS design cannot use a customer key (see README "Encryption exceptions").
SSE_S3_ALLOWED = ("AccessLogs", "AlbAccessLogs", "ArchiveAccessLogs", "WebAccessLogs", "Web")


def test_cdk_nag_has_no_unsuppressed_errors(stacks):
    for name, stack in stacks.all().items():
        errors = Annotations.from_stack(stack).find_error("*", Match.string_like_regexp("AwsSolutions-.*"))
        assert errors == [], f"{name}: " + "; ".join(str(e.entry.data)[:160] for e in errors)


def test_no_security_group_accepts_the_internet(stacks):
    for name, logical_id, body in all_resources(stacks, "AWS::EC2::SecurityGroup"):
        for rule in props(body).get("SecurityGroupIngress", []):
            assert rule.get("CidrIp") != "0.0.0.0/0", f"{name}/{logical_id}"
            assert rule.get("CidrIpv6") != "::/0", f"{name}/{logical_id}"
    for name, logical_id, body in all_resources(stacks, "AWS::EC2::SecurityGroupIngress"):
        assert props(body).get("CidrIp") != "0.0.0.0/0", f"{name}/{logical_id}"
        assert props(body).get("CidrIpv6") != "::/0", f"{name}/{logical_id}"


def test_no_subnet_hands_out_public_ips(stacks):
    for name, logical_id, body in all_resources(stacks, "AWS::EC2::Subnet"):
        assert props(body).get("MapPublicIpOnLaunch") is not True, f"{name}/{logical_id}"


def test_only_load_balancer_is_internal(stacks):
    balancers = list(all_resources(stacks, "AWS::ElasticLoadBalancingV2::LoadBalancer"))
    assert len(balancers) == 1
    for _, _, body in balancers:
        assert props(body)["Scheme"] == "internal"


def test_nothing_is_internet_facing(stacks):
    for kind in ("AWS::EC2::Instance", "AWS::EC2::EIP", "AWS::CloudFront::Distribution", "AWS::ApiGateway::RestApi",
                 "AWS::ApiGatewayV2::Api", "AWS::Lambda::Url"):
        found = [(n, lid) for n, lid, body in all_resources(stacks, kind)
                 if not (kind == "AWS::EC2::EIP" and "publicSubnet" in lid)]  # NAT gateway EIP
        assert found == [], kind
    for name, logical_id, body in all_resources(stacks, "AWS::ECS::Service"):
        vpc = props(body)["NetworkConfiguration"]["AwsvpcConfiguration"]
        assert vpc["AssignPublicIp"] == "DISABLED", f"{name}/{logical_id}"


def test_log_groups_use_a_customer_key(stacks):
    groups = list(all_resources(stacks, "AWS::Logs::LogGroup"))
    assert groups
    for name, logical_id, body in groups:
        assert "KmsKeyId" in props(body), f"{name}/{logical_id} is not KMS encrypted"


def test_queues_and_topics_use_a_customer_key(stacks):
    for name, logical_id, body in all_resources(stacks, "AWS::SQS::Queue"):
        assert "KmsMasterKeyId" in props(body), f"{name}/{logical_id}"
    for name, logical_id, body in all_resources(stacks, "AWS::SNS::Topic"):
        assert "KmsMasterKeyId" in props(body), f"{name}/{logical_id}"


def test_buckets_block_public_access_and_use_cmk_unless_aws_forbids_it(stacks):
    for name, logical_id, body in all_resources(stacks, "AWS::S3::Bucket"):
        p = props(body)
        block = p["PublicAccessBlockConfiguration"]
        assert all(block[k] for k in ("BlockPublicAcls", "BlockPublicPolicy", "IgnorePublicAcls", "RestrictPublicBuckets"))
        rule = p["BucketEncryption"]["ServerSideEncryptionConfiguration"][0]["ServerSideEncryptionByDefault"]
        if rule["SSEAlgorithm"] != "aws:kms":
            assert logical_id.startswith(SSE_S3_ALLOWED), f"{name}/{logical_id} must use the storage CMK"
        else:
            assert "KMSMasterKeyID" in rule


def test_kms_keys_rotate(stacks):
    for name, logical_id, body in all_resources(stacks, "AWS::KMS::Key"):
        assert props(body)["EnableKeyRotation"] is True, f"{name}/{logical_id}"


def test_application_lambdas_run_in_the_vpc(stacks):
    found = 0
    for name, logical_id, body in all_resources(stacks, "AWS::Lambda::Function"):
        if is_cdk_provider(logical_id) or "Rotation" in logical_id:
            continue
        found += 1
        assert props(body).get("VpcConfig", {}).get("SubnetIds"), f"{name}/{logical_id} is not in the VPC"
    assert found == 6  # ingest worker, call dispatcher, call events, 3 auth challenges

