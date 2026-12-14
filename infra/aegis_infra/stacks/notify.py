"""Critical-alert queue, call dispatcher and End User Messaging voice events.

No phone number is bought here. `voice_origination_identity` (context) names a
number or pool registered separately; until it is set the dispatcher has no
permission to place calls and the backend treats calling as disabled.
"""

from __future__ import annotations

from aws_cdk import CfnOutput, Duration, Stack
from aws_cdk import aws_iam as iam
from aws_cdk import aws_kms as kms
from aws_cdk import aws_lambda as lambda_
from aws_cdk import aws_lambda_event_sources as sources
from aws_cdk import aws_sns as sns
from aws_cdk import aws_sns_subscriptions as subscriptions
from aws_cdk import aws_smsvoice as smsvoice
from aws_cdk import aws_sqs as sqs
from constructs import Construct

from ..common import vpc_function
from ..config import AegisConfig
from .data import DataStack
from .network import NetworkStack


class NotifyStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, network: NetworkStack,
                 data: DataStack, messaging_key: kms.IKey, data_key: kms.IKey, logs_key: kms.IKey, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        def queue(name: str, fifo: bool, dlq: sqs.IQueue | None = None, **extra) -> sqs.Queue:
            return sqs.Queue(
                self, name,
                fifo=fifo or None,
                content_based_deduplication=False if fifo else None,
                encryption=sqs.QueueEncryption.KMS,
                encryption_master_key=messaging_key,
                data_key_reuse=Duration.minutes(5),
                enforce_ssl=True,
                retention_period=Duration.days(14),
                dead_letter_queue=sqs.DeadLetterQueue(queue=dlq, max_receive_count=5) if dlq else None,
                **extra,
            )

        self.critical_dlq = queue("CriticalAlertsDlq", fifo=True)
        self.critical_alerts = queue("CriticalAlerts", fifo=True, dlq=self.critical_dlq,
                                     visibility_timeout=Duration.seconds(180))
        # Escalation rounds need a per-message delay, which FIFO queues do not offer.
        self.rounds_dlq = queue("CallRoundsDlq", fifo=False)
        self.call_rounds = queue("CallRounds", fifo=False, dlq=self.rounds_dlq,
                                 visibility_timeout=Duration.seconds(180))

        self.events_topic = sns.Topic(self, "VoiceEvents", master_key=messaging_key, enforce_ssl=True)
        self.events_topic.add_to_resource_policy(iam.PolicyStatement(
            principals=[iam.ServicePrincipal("sms-voice.amazonaws.com")],
            actions=["sns:Publish"],
            resources=[self.events_topic.topic_arn],
            conditions={"StringEquals": {"aws:SourceAccount": self.account}},
        ))
        self.configuration_set = smsvoice.CfnConfigurationSet(
            self, "VoiceConfigurationSet",
            configuration_set_name=cfg.voice_configuration_set_name,
            event_destinations=[smsvoice.CfnConfigurationSet.EventDestinationProperty(
                enabled=True,
                event_destination_name="call-events",
                matching_event_types=["ALL"],
                sns_destination=smsvoice.CfnConfigurationSet.SnsDestinationProperty(topic_arn=self.events_topic.topic_arn),
            )],
        )

        env = {
            **data.db_environment(),
            "CRITICAL_ALERT_QUEUE_URL": self.critical_alerts.queue_url,
            "CALL_ROUNDS_QUEUE_URL": self.call_rounds.queue_url,
            "VOICE_ORIGINATION_IDENTITY": cfg.voice_origination_identity,
            "VOICE_CONFIGURATION_SET": cfg.voice_configuration_set_name,
            "KMS_KEY_ID": data_key.key_arn,
        }
        self.dispatcher = vpc_function(
            self, "CallDispatcher", cfg=cfg,
            code=lambda_.Code.from_asset(str(cfg.lambda_asset("call_dispatcher"))),
            vpc=network.vpc, security_group=network.lambda_sg, logs_key=logs_key,
            environment=env, timeout=Duration.seconds(60),
        )
        max_concurrency = int(cfg.size("dispatcher_max_concurrency"))
        self.dispatcher.add_event_source(sources.SqsEventSource(self.critical_alerts, batch_size=1,
                                                                report_batch_item_failures=True))
        self.dispatcher.add_event_source(sources.SqsEventSource(self.call_rounds, batch_size=5,
                                                                report_batch_item_failures=True,
                                                                max_concurrency=max(2, max_concurrency)))
        self.call_rounds.grant_send_messages(self.dispatcher)
        data.grant_runtime(self.dispatcher)
        data_key.grant_decrypt(self.dispatcher)

        if cfg.voice_origination_identity:
            identity = cfg.voice_origination_identity
            arn_base = f"arn:aws:sms-voice:{self.region}:{self.account}"
            identities = [identity] if identity.startswith("arn:") else [
                f"{arn_base}:phone-number/{identity}", f"{arn_base}:pool/{identity}"]
            self.dispatcher.add_to_role_policy(iam.PolicyStatement(
                actions=["sms-voice:SendVoiceMessage"],
                resources=[*identities, f"{arn_base}:configuration-set/{cfg.voice_configuration_set_name}"],
            ))

        self.call_events = vpc_function(
            self, "CallEvents", cfg=cfg,
            code=lambda_.Code.from_asset(str(cfg.lambda_asset("call_events"))),
            vpc=network.vpc, security_group=network.lambda_sg, logs_key=logs_key,
            environment=data.db_environment(), timeout=Duration.seconds(30), memory_mib=256,
        )
        self.events_topic.add_subscription(subscriptions.LambdaSubscription(self.call_events))
        data.grant_runtime(self.call_events)

        CfnOutput(self, "CriticalAlertsQueueUrl", value=self.critical_alerts.queue_url)
