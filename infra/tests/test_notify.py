from __future__ import annotations

import json

from aws_cdk.assertions import Match

from .conftest import synth
from .helpers import props, resources, template


def _queues(stack):
    return {lid: props(body) for lid, body in resources(stack, "AWS::SQS::Queue").items()}


def test_critical_alerts_is_fifo_with_fifo_dlq(stacks):
    queues = _queues(stacks.notify)
    main = next(p for lid, p in queues.items() if lid.startswith("CriticalAlerts") and "Dlq" not in lid)
    dlq_id = next(lid for lid in queues if lid.startswith("CriticalAlertsDlq"))
    assert main["FifoQueue"] is True
    assert main["ContentBasedDeduplication"] is False
    assert queues[dlq_id]["FifoQueue"] is True
    assert dlq_id in json.dumps(main["RedrivePolicy"])
    assert main["RedrivePolicy"]["maxReceiveCount"] == 5


def test_voice_configuration_set_sends_events_to_sns(stacks):
    template(stacks.notify).has_resource_properties("AWS::SMSVOICE::ConfigurationSet", {
        "ConfigurationSetName": "aegis-voice",
        "EventDestinations": [Match.object_like({"SnsDestination": Match.any_value(), "Enabled": True})],
    })


def test_no_phone_number_is_bought(stacks):
    for kind in ("AWS::SMSVOICE::PhoneNumber", "AWS::SMSVOICE::Pool", "AWS::SMSVOICE::SenderId"):
        template(stacks.notify).resource_count_is(kind, 0)


def test_dispatcher_in_vpc_and_scoped_to_origination_identity(stacks):
    t = template(stacks.notify)
    t.has_resource_properties("AWS::Lambda::Function", {
        "Environment": {"Variables": Match.object_like({"VOICE_ORIGINATION_IDENTITY": "phone-test"})},
        "VpcConfig": Match.any_value(),
    })
    policies = json.dumps([props(p) for p in resources(stacks.notify, "AWS::IAM::Policy").values()])
    assert "sms-voice:SendVoiceMessage" in policies
    assert "phone-number/phone-test" in policies


def test_without_origination_identity_no_call_permission(lambda_root):
    quiet = synth(lambda_root, "lean", voice_origination_identity="")
    policies = json.dumps([props(p) for p in resources(quiet.notify, "AWS::IAM::Policy").values()])
    assert "SendVoiceMessage" not in policies
