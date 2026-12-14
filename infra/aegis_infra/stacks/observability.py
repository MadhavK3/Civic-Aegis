"""Alarms on the paths that lose data or miss an alert, sent to an encrypted SNS topic."""

from __future__ import annotations

from aws_cdk import Duration, Stack
from aws_cdk import aws_cloudwatch as cw
from aws_cdk import aws_cloudwatch_actions as cw_actions
from aws_cdk import aws_elasticloadbalancingv2 as elbv2
from aws_cdk import aws_kms as kms
from aws_cdk import aws_sns as sns
from aws_cdk import aws_sns_subscriptions as subscriptions
from constructs import Construct

from ..config import AegisConfig
from .app import AppStack
from .data import DataStack
from .ingest import IngestStack
from .notify import NotifyStack


class ObservabilityStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, app: AppStack, data: DataStack,
                 ingest: IngestStack, notify: NotifyStack, messaging_key: kms.IKey, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        self.topic = sns.Topic(self, "Alarms", master_key=messaging_key, enforce_ssl=True)
        for address in cfg.alarm_emails:
            self.topic.add_subscription(subscriptions.EmailSubscription(address))
        action = cw_actions.SnsAction(self.topic)
        five_min = Duration.minutes(5)

        def alarm(name: str, metric: cw.IMetric, threshold: float, description: str,
                  comparison=cw.ComparisonOperator.GREATER_THAN_THRESHOLD, periods: int = 1) -> cw.Alarm:
            created = cw.Alarm(self, name, metric=metric, threshold=threshold, evaluation_periods=periods,
                               comparison_operator=comparison, alarm_description=description,
                               treat_missing_data=cw.TreatMissingData.NOT_BREACHING)
            created.add_alarm_action(action)
            created.add_ok_action(action)
            return created

        self.alarms = [
            alarm("IngestIteratorAge", ingest.stream.metric_get_records_iterator_age_milliseconds(
                period=Duration.minutes(1), statistic="Maximum"), 60_000,
                "Telemetry is more than a minute behind real time", periods=3),
            alarm("IngestErrors", ingest.worker.metric_errors(period=five_min), 0, "ingest-worker invocations failed"),
            alarm("IngestFailuresQueued", ingest.failures.metric_approximate_number_of_messages_visible(period=five_min),
                  0, "Kinesis batches dropped to the ingest failure queue"),
            alarm("CriticalAlertsDlq", notify.critical_dlq.metric_approximate_number_of_messages_visible(period=Duration.minutes(1)),
                  0, "A critical alert could not be dispatched to phone calls"),
            alarm("CriticalAlertsAge", notify.critical_alerts.metric_approximate_age_of_oldest_message(period=Duration.minutes(1)),
                  120, "Critical alerts are waiting more than 2 minutes for the dispatcher"),
            alarm("DispatcherErrors", notify.dispatcher.metric_errors(period=five_min), 0, "call-dispatcher failed"),
            alarm("AlbTarget5xx", app.alb.metrics.http_code_target(
                code=elbv2.HttpCodeTarget.TARGET_5XX_COUNT,
                period=five_min), 10, "api returns server errors"),
            alarm("ApiUnhealthy", app.api_target.metrics.unhealthy_host_count(period=Duration.minutes(1)), 0,
                  "An api task is failing health checks", periods=3),
            alarm("AuroraCapacityHigh", data.cluster.metric("ServerlessDatabaseCapacity", period=five_min,
                                                            statistic="Average"),
                  float(cfg.size("aurora_max_acu")) * 0.8, "Aurora is near its maximum ACU", periods=3),
            alarm("ApiCpuHigh", app.api_service.metric_cpu_utilization(period=five_min), 85,
                  "api CPU high even after autoscaling", periods=3),
        ]
