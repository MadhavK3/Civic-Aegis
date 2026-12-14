from __future__ import annotations

from aws_cdk.assertions import Match

from .conftest import synth
from .helpers import props, resources, template


def test_four_rotating_customer_keys(stacks):
    t = template(stacks.security)
    t.resource_count_is("AWS::KMS::Key", 4)
    t.all_resources_properties("AWS::KMS::Key", {"EnableKeyRotation": True})


def test_cloudtrail_validates_files_into_object_lock_bucket(stacks):
    t = template(stacks.security)
    t.has_resource_properties("AWS::CloudTrail::Trail", {
        "EnableLogFileValidation": True, "IsMultiRegionTrail": True, "IncludeGlobalServiceEvents": True,
        "KMSKeyId": Match.any_value(),
    })
    locked = [b for b in resources(stacks.security, "AWS::S3::Bucket").values()
              if props(b).get("ObjectLockEnabled")]
    assert len(locked) == 1
    assert props(locked[0])["ObjectLockConfiguration"]["Rule"]["DefaultRetention"]["Mode"] == "GOVERNANCE"


def test_detective_services_enabled(stacks):
    t = template(stacks.security)
    t.has_resource_properties("AWS::GuardDuty::Detector", {"Enable": True})
    t.has_resource_properties("AWS::SecurityHub::Hub", {"EnableDefaultStandards": True})
    t.resource_count_is("AWS::Config::ConfigurationRecorder", 1)
    t.resource_count_is("AWS::Config::DeliveryChannel", 1)


def test_account_wide_services_can_be_switched_off(lambda_root):
    off = synth(lambda_root, "lean", create_cloudtrail=False, enable_guardduty=False,
                enable_securityhub=False, enable_config=False)
    t = template(off.security)
    for kind in ("AWS::CloudTrail::Trail", "AWS::GuardDuty::Detector", "AWS::SecurityHub::Hub",
                 "AWS::Config::ConfigurationRecorder"):
        t.resource_count_is(kind, 0)
