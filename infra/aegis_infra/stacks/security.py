"""KMS keys for every data class, plus the account-wide detective controls."""

from __future__ import annotations

from aws_cdk import Duration, RemovalPolicy, Stack
from aws_cdk import aws_cloudtrail as cloudtrail
from aws_cdk import aws_config as config
from aws_cdk import aws_guardduty as guardduty
from aws_cdk import aws_iam as iam
from aws_cdk import aws_kms as kms
from aws_cdk import aws_securityhub as securityhub
from constructs import Construct

from ..common import access_log_bucket, secure_bucket
from ..config import AegisConfig


class SecurityStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        self.cfg = cfg

        def key(name: str, description: str) -> kms.Key:
            return kms.Key(
                self, name,
                alias=f"alias/{cfg.prefix}/{name.lower()}",
                description=description,
                enable_key_rotation=True,
                removal_policy=RemovalPolicy.RETAIN,
                pending_window=Duration.days(30),
            )

        self.data_key = key("Data", "Aurora, Valkey, Secrets Manager, column envelope keys")
        self.storage_key = key("Storage", "S3 buckets: audit, archive, web bundle")
        self.messaging_key = key("Messaging", "Kinesis, Firehose, SQS, SNS")
        self.logs_key = key("Logs", "CloudWatch Logs")

        self.logs_key.add_to_resource_policy(iam.PolicyStatement(
            principals=[iam.ServicePrincipal(f"logs.{self.region}.amazonaws.com")],
            actions=["kms:Encrypt*", "kms:Decrypt*", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:Describe*"],
            resources=["*"],
            conditions={"ArnLike": {"kms:EncryptionContext:aws:logs:arn": f"arn:aws:logs:{self.region}:{self.account}:*"}},
        ))
        # CloudWatch alarms and End User Messaging publish to SNS topics encrypted with this key
        self.messaging_key.add_to_resource_policy(iam.PolicyStatement(
            principals=[
                iam.ServicePrincipal("cloudwatch.amazonaws.com"),
                iam.ServicePrincipal("sms-voice.amazonaws.com"),
                iam.ServicePrincipal("iot.amazonaws.com"),
            ],
            actions=["kms:Decrypt", "kms:GenerateDataKey*"],
            resources=["*"],
            conditions={"StringEquals": {"aws:SourceAccount": self.account}},
        ))

        self.access_logs = access_log_bucket(self, "AccessLogs")
        self.audit_bucket = secure_bucket(
            self, "Audit",
            key=self.storage_key,
            access_logs=self.access_logs,
            object_lock_days=cfg.audit_retention_days,
        )

        if cfg.create_cloudtrail:
            self._cloudtrail()
        if cfg.enable_guardduty:
            self._guardduty()
        if cfg.enable_securityhub:
            securityhub.CfnHub(self, "SecurityHub", enable_default_standards=True,
                               control_finding_generator="SECURITY_CONTROL", auto_enable_controls=True)
        if cfg.enable_config:
            self._config()

    def _cloudtrail(self) -> None:
        trail_arn = f"arn:aws:cloudtrail:{self.region}:{self.account}:trail/{self.cfg.prefix}-trail"
        self.storage_key.add_to_resource_policy(iam.PolicyStatement(
            principals=[iam.ServicePrincipal("cloudtrail.amazonaws.com")],
            actions=["kms:GenerateDataKey*", "kms:DescribeKey"],
            resources=["*"],
            conditions={"StringEquals": {"aws:SourceArn": trail_arn},
                        "StringLike": {"kms:EncryptionContext:aws:cloudtrail:arn": f"arn:aws:cloudtrail:*:{self.account}:trail/*"}},
        ))
        self.trail = cloudtrail.Trail(
            self, "Trail",
            trail_name=f"{self.cfg.prefix}-trail",
            bucket=self.audit_bucket,
            s3_key_prefix="cloudtrail",
            encryption_key=self.storage_key,
            enable_file_validation=True,
            is_multi_region_trail=True,
            include_global_service_events=True,
        )

    def _guardduty(self) -> None:
        feature = guardduty.CfnDetector.CFNFeatureConfigurationProperty
        guardduty.CfnDetector(
            self, "GuardDuty",
            enable=True,
            finding_publishing_frequency="FIFTEEN_MINUTES",
            features=[
                feature(name="S3_DATA_EVENTS", status="ENABLED"),
                feature(name="RDS_LOGIN_EVENTS", status="ENABLED"),
                feature(name="LAMBDA_NETWORK_LOGS", status="ENABLED"),
                feature(
                    name="RUNTIME_MONITORING", status="ENABLED",
                    additional_configuration=[guardduty.CfnDetector.CFNFeatureAdditionalConfigurationProperty(
                        name="ECS_FARGATE_AGENT_MANAGEMENT", status="ENABLED")],
                ),
            ],
        )

    def _config(self) -> None:
        self.storage_key.add_to_resource_policy(iam.PolicyStatement(
            principals=[iam.ServicePrincipal("config.amazonaws.com")],
            actions=["kms:Decrypt", "kms:GenerateDataKey"],
            resources=["*"],
            conditions={"StringEquals": {"aws:SourceAccount": self.account}},
        ))
        bucket = self.audit_bucket
        config_principal = iam.ServicePrincipal("config.amazonaws.com")
        source = {"StringEquals": {"aws:SourceAccount": self.account}}
        bucket.add_to_resource_policy(iam.PolicyStatement(
            principals=[config_principal], actions=["s3:GetBucketAcl", "s3:ListBucket"],
            resources=[bucket.bucket_arn], conditions=source))
        bucket.add_to_resource_policy(iam.PolicyStatement(
            principals=[config_principal], actions=["s3:PutObject"],
            resources=[bucket.arn_for_objects(f"config/AWSLogs/{self.account}/Config/*")],
            conditions={"StringEquals": {"aws:SourceAccount": self.account, "s3:x-amz-acl": "bucket-owner-full-control"}}))

        role = iam.CfnServiceLinkedRole(self, "ConfigServiceRole", aws_service_name="config.amazonaws.com")
        recorder = config.CfnConfigurationRecorder(
            self, "ConfigRecorder",
            role_arn=f"arn:aws:iam::{self.account}:role/aws-service-role/config.amazonaws.com/AWSServiceRoleForConfig",
            recording_group=config.CfnConfigurationRecorder.RecordingGroupProperty(
                all_supported=True, include_global_resource_types=True),
        )
        recorder.node.add_dependency(role)
        channel = config.CfnDeliveryChannel(
            self, "ConfigDelivery",
            s3_bucket_name=bucket.bucket_name,
            s3_key_prefix="config",
            s3_kms_key_arn=self.storage_key.key_arn,
        )
        channel.node.add_dependency(recorder)
