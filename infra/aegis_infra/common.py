"""Small building blocks shared by the stacks: encrypted buckets, log groups, Lambdas."""

from __future__ import annotations

from typing import Dict, Iterable, List, Optional, Sequence

from aws_cdk import Duration, RemovalPolicy, Stack
from aws_cdk import aws_ec2 as ec2
from aws_cdk import aws_iam as iam
from aws_cdk import aws_kms as kms
from aws_cdk import aws_lambda as lambda_
from aws_cdk import aws_logs as logs
from aws_cdk import aws_s3 as s3
from cdk_nag import NagPackSuppression, NagSuppressions
from constructs import Construct

from .config import AegisConfig

PYTHON_RUNTIME = lambda_.Runtime.PYTHON_3_12  # matches backend CI and the Lambda image base


def access_log_bucket(scope: Construct, construct_id: str) -> s3.Bucket:
    """Target for S3 server access logs and ALB logs. Those services only write to SSE-S3 buckets."""
    bucket = s3.Bucket(
        scope, construct_id,
        encryption=s3.BucketEncryption.S3_MANAGED,
        block_public_access=s3.BlockPublicAccess.BLOCK_ALL,
        enforce_ssl=True,
        versioned=True,
        object_ownership=s3.ObjectOwnership.BUCKET_OWNER_PREFERRED,
        removal_policy=RemovalPolicy.RETAIN,
        lifecycle_rules=[s3.LifecycleRule(expiration=Duration.days(400))],
    )
    suppress(bucket, [("AwsSolutions-S1", "This bucket is the access-log target; logging it to itself would loop.")])
    return bucket


def secure_bucket(
    scope: Construct,
    construct_id: str,
    *,
    key: kms.IKey,
    access_logs: s3.IBucket,
    bucket_name: Optional[str] = None,
    object_lock_days: Optional[int] = None,
) -> s3.Bucket:
    kwargs = {}
    if object_lock_days:
        kwargs["object_lock_enabled"] = True
        kwargs["object_lock_default_retention"] = s3.ObjectLockRetention.governance(Duration.days(object_lock_days))
    return s3.Bucket(
        scope, construct_id,
        bucket_name=bucket_name,
        encryption=s3.BucketEncryption.KMS,
        encryption_key=key,
        bucket_key_enabled=True,
        block_public_access=s3.BlockPublicAccess.BLOCK_ALL,
        enforce_ssl=True,
        versioned=True,
        server_access_logs_bucket=access_logs,
        server_access_logs_prefix=f"{construct_id.lower()}/",
        removal_policy=RemovalPolicy.RETAIN,
        **kwargs,
    )


def log_group(scope: Construct, construct_id: str, cfg: AegisConfig, key: kms.IKey, name: Optional[str] = None) -> logs.LogGroup:
    group = logs.LogGroup(
        scope, construct_id,
        log_group_name=name,
        encryption_key=key,
        removal_policy=RemovalPolicy.RETAIN,
    )
    # Any CloudWatch-supported day count from context, without mapping it onto the enum.
    group.node.default_child.retention_in_days = cfg.log_retention_days
    return group


def vpc_function(
    scope: Construct,
    construct_id: str,
    *,
    cfg: AegisConfig,
    code: lambda_.Code,
    vpc: ec2.IVpc,
    security_group: ec2.ISecurityGroup,
    logs_key: kms.IKey,
    environment: Dict[str, str],
    handler: str = "handler.handler",
    timeout: Duration = Duration.seconds(30),
    memory_mib: int = 512,
    reserved: bool = True,
) -> lambda_.Function:
    fn = lambda_.Function(
        scope, construct_id,
        runtime=PYTHON_RUNTIME,
        handler=handler,
        code=code,
        vpc=vpc,
        vpc_subnets=ec2.SubnetSelection(subnet_group_name="app"),
        security_groups=[security_group],
        environment=environment,
        timeout=timeout,
        memory_size=memory_mib,
        architecture=lambda_.Architecture.X86_64,
        log_group=log_group(scope, f"{construct_id}Logs", cfg, logs_key),
        reserved_concurrent_executions=cfg.lambda_reserved_concurrency if reserved else None,
        tracing=lambda_.Tracing.ACTIVE,
    )
    suppress_lambda_role(fn)
    return fn


def suppress(construct: Construct, rules: Iterable[tuple], apply_to_children: bool = True, applies_to: Optional[List[str]] = None) -> None:
    NagSuppressions.add_resource_suppressions(
        construct,
        [NagPackSuppression(id=rule, reason=reason, applies_to=applies_to) for rule, reason in rules],
        apply_to_children=apply_to_children,
    )


def suppress_lambda_role(fn: lambda_.Function) -> None:
    suppress(fn, [
        ("AwsSolutions-IAM4", "AWSLambdaBasicExecutionRole / AWSLambdaVPCAccessExecutionRole are the AWS-maintained minimum for a VPC Lambda."),
        ("AwsSolutions-IAM5", "Wildcards come from CDK grant helpers (X-Ray, ENI management, KMS GenerateDataKey*) scoped to specific resources."),
        ("AwsSolutions-L1", "Pinned to Python 3.12 to match the backend's tested runtime; bump together with backend CI."),
    ])


def stack_suppressions(stack: Stack, rules: Sequence[tuple]) -> None:
    NagSuppressions.add_stack_suppressions(stack, [NagPackSuppression(id=r, reason=why) for r, why in rules])


def account_principal(stack: Stack) -> iam.IPrincipal:
    return iam.AccountPrincipal(stack.account)
