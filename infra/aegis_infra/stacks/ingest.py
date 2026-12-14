"""IoT Core -> Kinesis (partitioned by node uid) -> ingest-worker Lambda, plus a Firehose raw archive."""

from __future__ import annotations

from aws_cdk import CfnOutput, Duration, Size, Stack
from aws_cdk import aws_ecr as ecr
from aws_cdk import aws_ec2 as ec2
from aws_cdk import aws_iam as iam
from aws_cdk import aws_iot as iot
from aws_cdk import aws_kinesis as kinesis
from aws_cdk import aws_kinesisfirehose as firehose
from aws_cdk import aws_kms as kms
from aws_cdk import aws_lambda as lambda_
from aws_cdk import aws_lambda_event_sources as sources
from aws_cdk import aws_sqs as sqs
from constructs import Construct

from ..common import access_log_bucket, log_group, secure_bucket, suppress, suppress_lambda_role
from ..config import AegisConfig
from .data import DataStack
from .network import NetworkStack
from .notify import NotifyStack


class IngestStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, network: NetworkStack,
                 data: DataStack, notify: NotifyStack, worker_repository: ecr.IRepository,
                 messaging_key: kms.IKey, storage_key: kms.IKey, logs_key: kms.IKey, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        self.stream = kinesis.Stream(
            self, "Telemetry",
            stream_name=f"{cfg.prefix}-telemetry",
            stream_mode=kinesis.StreamMode.ON_DEMAND,
            encryption=kinesis.StreamEncryption.KMS,
            encryption_key=messaging_key,
            retention_period=Duration.hours(cfg.kinesis_retention_hours),
        )

        self._iot(cfg, logs_key)

        self.failures = sqs.Queue(
            self, "IngestFailures",
            encryption=sqs.QueueEncryption.KMS, encryption_master_key=messaging_key,
            enforce_ssl=True, retention_period=Duration.days(14),
        )
        suppress(self.failures, [("AwsSolutions-SQS3", "This queue is itself the on-failure destination of the Kinesis event source.")])

        self.worker = lambda_.DockerImageFunction(
            self, "IngestWorker",
            code=lambda_.DockerImageCode.from_ecr(worker_repository, tag_or_digest=cfg.image_tag),
            vpc=network.vpc,
            vpc_subnets=ec2.SubnetSelection(subnet_group_name="app"),
            security_groups=[network.lambda_sg],
            memory_size=1024,
            timeout=Duration.seconds(60),
            architecture=lambda_.Architecture.X86_64,
            tracing=lambda_.Tracing.ACTIVE,
            log_group=log_group(self, "IngestWorkerLogs", cfg, logs_key),
            reserved_concurrent_executions=cfg.lambda_reserved_concurrency,
            environment={
                **data.db_environment(),
                "CRITICAL_ALERT_QUEUE_URL": notify.critical_alerts.queue_url,
                "STREAM_SOURCE_STORE": "valkey",
            },
        )
        suppress_lambda_role(self.worker)
        self.worker.add_event_source(sources.KinesisEventSource(
            self.stream,
            starting_position=lambda_.StartingPosition.LATEST,
            batch_size=cfg.ingest_batch_size,
            max_batching_window=Duration.seconds(0),
            parallelization_factor=int(cfg.size("ingest_parallelization")),
            bisect_batch_on_error=True,
            report_batch_item_failures=True,
            retry_attempts=5,
            max_record_age=Duration.hours(1),
            on_failure=sources.SqsDlq(self.failures),
        ))
        data.grant_runtime(self.worker)
        notify.critical_alerts.grant_send_messages(self.worker)

        self._archive(cfg, storage_key, logs_key)
        CfnOutput(self, "TelemetryStream", value=self.stream.stream_name)

    def _iot(self, cfg: AegisConfig, logs_key: kms.IKey) -> None:
        prefix = f"arn:aws:iot:{self.region}:{self.account}"
        thing = "${iot:Connection.Thing.ThingName}"
        topic_root = cfg.iot_topic_filter.split("/")[0]
        # Each gateway is a thing; it may only publish to topics carrying its own thing name as network id.
        self.gateway_policy = iot.CfnPolicy(
            self, "GatewayPolicy",
            policy_name=f"{cfg.prefix}-gateway",
            policy_document={
                "Version": "2012-10-17",
                "Statement": [
                    {"Effect": "Allow", "Action": "iot:Connect", "Resource": f"{prefix}:client/{thing}",
                     "Condition": {"Bool": {"iot:Connection.Thing.IsAttached": "true"}}},
                    {"Effect": "Allow", "Action": "iot:Publish",
                     "Resource": [f"{prefix}:topic/{topic_root}/{stream}/{thing}/telemetry" for stream in cfg.streams]},
                ],
            },
        )

        rule_role = iam.Role(self, "TopicRuleRole", assumed_by=iam.ServicePrincipal("iot.amazonaws.com"))
        self.stream.grant_write(rule_role)
        error_logs = log_group(self, "TopicRuleErrors", cfg, logs_key)
        error_logs.grant_write(rule_role)
        streams = ", ".join(f"'{s}'" for s in cfg.streams)
        self.topic_rule = iot.CfnTopicRule(
            self, "TelemetryRule",
            topic_rule_payload=iot.CfnTopicRule.TopicRulePayloadProperty(
                sql=(f"SELECT *, topic(2) AS stream, topic(3) AS network_id, timestamp() AS received_at "
                     f"FROM '{cfg.iot_topic_filter}' WHERE topic(2) IN [{streams}]"),
                aws_iot_sql_version="2016-03-23",
                rule_disabled=False,
                actions=[iot.CfnTopicRule.ActionProperty(kinesis=iot.CfnTopicRule.KinesisActionProperty(
                    stream_name=self.stream.stream_name,
                    partition_key=cfg.kinesis_partition_key,
                    role_arn=rule_role.role_arn,
                ))],
                error_action=iot.CfnTopicRule.ActionProperty(cloudwatch_logs=iot.CfnTopicRule.CloudwatchLogsActionProperty(
                    log_group_name=error_logs.log_group_name, role_arn=rule_role.role_arn)),
            ),
        )
        suppress(rule_role, [("AwsSolutions-IAM5", "CDK grant helpers add kms:GenerateDataKey* / ReEncrypt* on the stream key only.")])

    def _archive(self, cfg: AegisConfig, storage_key: kms.IKey, logs_key: kms.IKey) -> None:
        access_logs = access_log_bucket(self, "ArchiveAccessLogs")
        self.archive = secure_bucket(self, "RawArchive", key=storage_key, access_logs=access_logs,
                                     object_lock_days=cfg.audit_retention_days)
        delivery_logs = log_group(self, "ArchiveDeliveryLogs", cfg, logs_key)
        self.delivery = firehose.DeliveryStream(
            self, "ArchiveDelivery",
            source=firehose.KinesisStreamSource(self.stream),
            destination=firehose.S3Bucket(
                self.archive,
                encryption_key=storage_key,
                compression=firehose.Compression.GZIP,
                data_output_prefix="raw/!{timestamp:yyyy}/!{timestamp:MM}/!{timestamp:dd}/",
                error_output_prefix="errors/!{firehose:error-output-type}/!{timestamp:yyyy}/!{timestamp:MM}/",
                buffering_interval=Duration.minutes(5),
                buffering_size=Size.mebibytes(64),
                logging_config=firehose.EnableLogging(delivery_logs),
            ),
        )
        suppress(self.delivery, [
            ("AwsSolutions-KDF1", "Firehose SSE cannot be set with a Kinesis stream source; records are KMS encrypted in the stream and in S3."),
        ])
        suppress(self.delivery, [("AwsSolutions-IAM5", "Firehose role wildcards are object keys under the archive bucket and KMS GenerateDataKey*.")])
