from __future__ import annotations

from aws_cdk.assertions import Match

from .conftest import synth
from .helpers import props, resources, template


def test_client_vpn_mutual_tls_saml_split_tunnel(stacks):
    t = template(stacks.vpn)
    endpoint = props(next(iter(resources(stacks.vpn, "AWS::EC2::ClientVpnEndpoint").values())))
    kinds = {a["Type"] for a in endpoint["AuthenticationOptions"]}
    assert kinds == {"certificate-authentication", "federated-authentication"}
    assert endpoint["SplitTunnel"] is True
    assert endpoint["ConnectionLogOptions"]["Enabled"] is True
    assert endpoint["DnsServers"] == ["10.20.0.2"]
    t.has_resource_properties("AWS::EC2::ClientVpnAuthorizationRule", {
        "TargetNetworkCidr": "10.20.0.0/16", "AccessGroupId": "operators"})
    t.resource_count_is("AWS::EC2::ClientVpnAuthorizationRule", 1)


def test_vpn_subnet_associations_per_profile(lean, prod):
    template(lean.vpn).resource_count_is("AWS::EC2::ClientVpnTargetNetworkAssociation", 1)
    template(prod.vpn).resource_count_is("AWS::EC2::ClientVpnTargetNetworkAssociation", 2)


def test_vpn_stack_skipped_without_certificates(lambda_root):
    stacks = synth(lambda_root, "lean", vpn_server_certificate_arn="")
    assert stacks.vpn is None


def test_alarms_notify_encrypted_topic(stacks):
    t = template(stacks.observability)
    t.has_resource_properties("AWS::SNS::Topic", {"KmsMasterKeyId": Match.any_value()})
    t.has_resource_properties("AWS::SNS::Subscription", {"Protocol": "email", "Endpoint": "alerts@example.com"})
    alarms = resources(stacks.observability, "AWS::CloudWatch::Alarm")
    assert len(alarms) >= 10
    for alarm in alarms.values():
        assert props(alarm)["AlarmActions"]
