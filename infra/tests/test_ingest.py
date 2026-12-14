from __future__ import annotations

import json

from aws_cdk.assertions import Match

from .helpers import props, resources, template


def test_kinesis_on_demand_and_cmk_encrypted(stacks):
    template(stacks.ingest).has_resource_properties("AWS::Kinesis::Stream", {
        "StreamModeDetails": {"StreamMode": "ON_DEMAND"},
        "StreamEncryption": {"EncryptionType": "KMS", "KeyId": Match.any_value()},
    })


def test_topic_rule_partitions_by_node_uid_and_tags_stream(stacks):
    rule = props(next(iter(resources(stacks.ingest, "AWS::IoT::TopicRule").values())))["TopicRulePayload"]
    assert rule["Actions"][0]["Kinesis"]["PartitionKey"] == "${node_uid}"
    assert "topic(2) AS stream" in rule["Sql"]
    assert "'serial', 'mqtt'" in rule["Sql"]
    assert "CloudwatchLogs" in rule["ErrorAction"]


def test_gateway_policy_limits_publish_to_own_thing_topic(stacks):
    policy = props(next(iter(resources(stacks.ingest, "AWS::IoT::Policy").values())))["PolicyDocument"]
    text = json.dumps(policy)
    assert "${iot:Connection.Thing.ThingName}/telemetry" in text
    connect = next(s for s in policy["Statement"] if s["Action"] == "iot:Connect")
    assert connect["Condition"]["Bool"]["iot:Connection.Thing.IsAttached"] == "true"
    assert "*" not in json.dumps([s["Action"] for s in policy["Statement"]])


def test_worker_is_vpc_image_lambda_with_ordered_kinesis_source(stacks):
    t = template(stacks.ingest)
    t.has_resource_properties("AWS::Lambda::Function", {
        "PackageType": "Image",
        "VpcConfig": Match.object_like({"SubnetIds": Match.any_value()}),
    })
    t.has_resource_properties("AWS::Lambda::EventSourceMapping", {
        "BisectBatchOnFunctionError": True,
        "FunctionResponseTypes": ["ReportBatchItemFailures"],
        "MaximumBatchingWindowInSeconds": 0,
        "DestinationConfig": {"OnFailure": {"Destination": Match.any_value()}},
    })


def test_firehose_archives_into_object_locked_cmk_bucket(stacks):
    t = template(stacks.ingest)
    t.has_resource_properties("AWS::KinesisFirehose::DeliveryStream", {
        "DeliveryStreamType": "KinesisStreamAsSource",
        "ExtendedS3DestinationConfiguration": Match.object_like({
            "EncryptionConfiguration": {"KMSEncryptionConfig": Match.any_value()},
            "CompressionFormat": "GZIP",
        }),
    })
    locked = [b for b in resources(stacks.ingest, "AWS::S3::Bucket").values() if props(b).get("ObjectLockEnabled")]
    assert len(locked) == 1


def test_parallelization_differs_by_profile(lean, prod):
    def factor(stacks):
        esm = next(iter(resources(stacks.ingest, "AWS::Lambda::EventSourceMapping").values()))
        return props(esm)["ParallelizationFactor"]
    assert factor(lean) == 1
    assert factor(prod) == 2
