from __future__ import annotations

import pytest

from aegis_infra.config import PROFILES, AegisConfig, ConfigError

from .conftest import base_context


def test_lean_is_default_profile(lambda_root):
    context = base_context(lambda_root, "lean")
    del context["profile"]
    cfg = AegisConfig.from_mapping(context)
    assert cfg.profile == "lean"
    assert cfg.azs == ["ap-south-1a", "ap-south-1b"]
    assert cfg.size("network_firewall") is False


def test_profile_value_can_be_overridden(lambda_root):
    cfg = AegisConfig.from_mapping({**base_context(lambda_root, "lean"), "api_max_tasks": "8"})
    assert int(cfg.size("api_max_tasks")) == 8


def test_cli_strings_are_parsed_without_mangling_versions(lambda_root):
    cfg = AegisConfig.from_mapping({**base_context(lambda_root, "prod"), "aurora_engine_version": "17.10",
                                    "alarm_emails": '["a@example.com"]', "sms_mfa": "false",
                                    "account": "000000000000"})
    assert cfg.aurora_engine_version == "17.10"
    assert cfg.alarm_emails == ["a@example.com"]
    assert cfg.sms_mfa is False
    assert cfg.account == "000000000000"


@pytest.mark.parametrize("key", ["domain_name", "alb_certificate_arn", "cognito_domain_prefix", "bedrock_model_id", "image_tag"])
def test_required_values_fail_fast(lambda_root, key):
    with pytest.raises(ConfigError, match=key):
        AegisConfig.from_mapping({**base_context(lambda_root, "lean"), key: ""})


def test_missing_lambda_source_fails(tmp_path, lambda_root):
    with pytest.raises(ConfigError, match="does not exist"):
        AegisConfig.from_mapping({**base_context(lambda_root, "lean"), "lambda_asset_root": str(tmp_path)})


def test_unknown_profile_rejected(lambda_root):
    with pytest.raises(ConfigError):
        AegisConfig.from_mapping({**base_context(lambda_root, "lean"), "profile": "huge"})


def test_vpn_requires_group(lambda_root):
    with pytest.raises(ConfigError, match="vpn_authorized_group_id"):
        AegisConfig.from_mapping({**base_context(lambda_root, "lean"), "vpn_authorized_group_id": ""})


def test_profiles_define_same_keys():
    assert set(PROFILES["lean"]) == set(PROFILES["prod"])


def test_resolver_ip():
    assert AegisConfig.vpc_resolver_ip.fget(type("C", (), {"vpc_cidr": "10.20.0.0/16"})()) == "10.20.0.2"
