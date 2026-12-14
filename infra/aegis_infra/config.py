"""Deployment settings read from CDK context (cdk.json or `-c key=value`).

Every site-specific value (domain, CIDRs, certificates, phone origination,
model id, alarm e-mails) arrives here. Constructs never hold such literals.
Two sizing profiles exist: `lean` (default, a handful of users) and `prod`
(the full plan). A profile only fills in defaults; any key set explicitly in
context wins over it.
"""

from __future__ import annotations

import ipaddress
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Mapping, Optional

from constructs import Node

INFRA_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = INFRA_DIR.parent

PROFILES: Dict[str, Dict[str, Any]] = {
    "lean": {
        "az_count": 2,
        "network_firewall": False,
        "interface_endpoint_az_count": 1,
        "interface_endpoints": [
            "bedrock-runtime", "secretsmanager", "kms", "logs",
            "pinpoint-sms-voice-v2", "sqs", "kinesis-streams",
        ],
        "aurora_min_acu": 0,
        "aurora_max_acu": 4,
        "aurora_auto_pause_minutes": 30,
        "aurora_reader": False,
        "rds_proxy": False,
        "valkey_max_data_gb": 1,
        "valkey_max_ecpu_per_second": 5000,
        "api_cpu": 256,
        "api_memory_mib": 512,
        "api_min_tasks": 1,
        "api_max_tasks": 4,
        "separate_ai_gateway": False,
        "vpn_subnet_count": 1,
        "ingest_parallelization": 1,
        "dispatcher_max_concurrency": 2,
    },
    "prod": {
        "az_count": 3,
        "network_firewall": True,
        "interface_endpoint_az_count": 3,
        "interface_endpoints": [
            "bedrock-runtime", "secretsmanager", "kms", "logs", "sts",
            "ecr.api", "ecr.dkr", "iot.data", "pinpoint-sms-voice-v2",
            "sqs", "kinesis-streams", "monitoring",
        ],
        "aurora_min_acu": 0.5,
        "aurora_max_acu": 16,
        "aurora_auto_pause_minutes": 0,
        "aurora_reader": True,
        "rds_proxy": True,
        "valkey_max_data_gb": 10,
        "valkey_max_ecpu_per_second": 50000,
        "api_cpu": 512,
        "api_memory_mib": 1024,
        "api_min_tasks": 2,
        "api_max_tasks": 10,
        "separate_ai_gateway": True,
        "vpn_subnet_count": 2,
        "ingest_parallelization": 2,
        "dispatcher_max_concurrency": 5,
    },
}

# Lambda handlers the backend ships under backend/lambdas/<dir>/handler.py
LAMBDA_NAMES = (
    "call_dispatcher",
    "call_events",
    "auth_define_challenge",
    "auth_create_challenge",
    "auth_verify_challenge",
)


class ConfigError(ValueError):
    pass


def _coerce(value: Any) -> Any:
    """`-c key=value` always arrives as a string; accept JSON for lists, objects and booleans.

    Numbers stay strings here ("17.10" must not become 17.1); fields cast them explicitly.
    """
    if isinstance(value, str):
        text = value.strip()
        if text[:1] in "[{" or text in ("true", "false", "null"):
            try:
                return json.loads(text)
            except json.JSONDecodeError:
                return value
    return value


@dataclass
class AegisConfig:
    profile: str
    account: Optional[str]
    region: str
    prefix: str
    availability_zones: List[str]
    vpc_cidr: str
    domain_name: str
    egress_allowed_domains: List[str]
    streams: List[str]
    log_retention_days: int
    audit_retention_days: int
    create_cloudtrail: bool
    enable_guardduty: bool
    enable_securityhub: bool
    enable_config: bool
    aurora_engine_version: str
    backup_retention_days: int
    db_name: str
    db_app_user: str
    valkey_major_version: str
    kinesis_partition_key: str
    kinesis_retention_hours: int
    iot_topic_filter: str
    ingest_batch_size: int
    lambda_asset_root: Path
    lambda_reserved_concurrency: Optional[int]
    image_tag: str
    api_container_port: int
    api_target_protocol: str
    alb_certificate_arn: str
    web_bucket_name: str
    waf_rate_limit: int
    cognito_domain_prefix: str
    cognito_feature_plan: str
    sms_mfa: bool
    ses_from_email: str
    ses_identity_arn: str
    voice_origination_identity: str
    voice_configuration_set_name: str
    bedrock_model_id: str
    bedrock_model_regions: List[str]
    guardrail_regexes: List[Dict[str, str]]
    alarm_emails: List[str]
    vpn_server_certificate_arn: str
    vpn_client_root_certificate_arn: str
    vpn_saml_provider_arn: str
    vpn_authorized_group_id: str
    vpn_client_cidr: str
    sizing: Dict[str, Any] = field(default_factory=dict)

    # ---- sizing shortcuts -------------------------------------------------
    def size(self, key: str) -> Any:
        return self.sizing[key]

    @property
    def azs(self) -> List[str]:
        return self.availability_zones[: int(self.size("az_count"))]

    @property
    def vpc_resolver_ip(self) -> str:
        network = ipaddress.ip_network(self.vpc_cidr)
        return str(network.network_address + 2)

    @property
    def web_bucket(self) -> str:
        # The ALB -> S3 endpoint pattern needs the bucket name to equal the Host header.
        return self.web_bucket_name or self.domain_name

    def lambda_asset(self, name: str) -> Path:
        return self.lambda_asset_root / name

    @property
    def vpn_enabled(self) -> bool:
        return bool(self.vpn_server_certificate_arn and self.vpn_client_root_certificate_arn and self.vpn_saml_provider_arn)

    # ---- construction -----------------------------------------------------
    @classmethod
    def from_mapping(cls, raw: Mapping[str, Any]) -> "AegisConfig":
        values = {key: _coerce(value) for key, value in raw.items()}
        profile = str(values.get("profile") or "lean")
        if profile not in PROFILES:
            raise ConfigError(f"profile must be one of {sorted(PROFILES)}, got {profile!r}")
        sizing = dict(PROFILES[profile])
        for key in list(sizing):
            if values.get(key) is not None:
                sizing[key] = values[key]

        def get(key: str, default: Any = None) -> Any:
            value = values.get(key)
            return default if value is None else value

        asset_root = Path(get("lambda_asset_root", "../backend/lambdas"))
        if not asset_root.is_absolute():
            asset_root = (INFRA_DIR / asset_root).resolve()

        reserved = get("lambda_reserved_concurrency")
        cfg = cls(
            profile=profile,
            account=str(get("account")) if get("account") else None,
            region=get("region", "ap-south-1"),
            prefix=get("prefix", "aegis"),
            availability_zones=list(get("availability_zones", [])),
            vpc_cidr=get("vpc_cidr", "10.20.0.0/16"),
            domain_name=get("domain_name", ""),
            egress_allowed_domains=list(get("egress_allowed_domains", [])),
            streams=list(get("streams", ["serial", "mqtt"])),
            log_retention_days=int(get("log_retention_days", 365)),
            audit_retention_days=int(get("audit_retention_days", 365)),
            create_cloudtrail=bool(get("create_cloudtrail", True)),
            enable_guardduty=bool(get("enable_guardduty", True)),
            enable_securityhub=bool(get("enable_securityhub", True)),
            enable_config=bool(get("enable_config", True)),
            aurora_engine_version=str(get("aurora_engine_version", "17.9")),
            backup_retention_days=int(get("backup_retention_days", 35)),
            db_name=get("db_name", "aegis"),
            db_app_user=get("db_app_user", "aegis_app"),
            valkey_major_version=str(get("valkey_major_version", "8")),
            kinesis_partition_key=get("kinesis_partition_key", "${node_uid}"),
            kinesis_retention_hours=int(get("kinesis_retention_hours", 24)),
            iot_topic_filter=get("iot_topic_filter", "aegis/+/+/telemetry"),
            ingest_batch_size=int(get("ingest_batch_size", 100)),
            lambda_asset_root=asset_root,
            lambda_reserved_concurrency=None if reserved in (None, "", 0) else int(reserved),
            image_tag=str(get("image_tag", "")),
            api_container_port=int(get("api_container_port", 8000)),
            api_target_protocol=str(get("api_target_protocol", "HTTPS")).upper(),
            alb_certificate_arn=get("alb_certificate_arn", ""),
            web_bucket_name=get("web_bucket_name", ""),
            waf_rate_limit=int(get("waf_rate_limit", 1000)),
            cognito_domain_prefix=get("cognito_domain_prefix", ""),
            cognito_feature_plan=str(get("cognito_feature_plan", "ESSENTIALS")).upper(),
            sms_mfa=bool(get("sms_mfa", True)),
            ses_from_email=get("ses_from_email", ""),
            ses_identity_arn=get("ses_identity_arn", ""),
            voice_origination_identity=get("voice_origination_identity", ""),
            voice_configuration_set_name=get("voice_configuration_set_name", "aegis-voice"),
            bedrock_model_id=get("bedrock_model_id", ""),
            bedrock_model_regions=list(get("bedrock_model_regions", [])),
            guardrail_regexes=list(get("guardrail_regexes", [])),
            alarm_emails=list(get("alarm_emails", [])),
            vpn_server_certificate_arn=get("vpn_server_certificate_arn", ""),
            vpn_client_root_certificate_arn=get("vpn_client_root_certificate_arn", ""),
            vpn_saml_provider_arn=get("vpn_saml_provider_arn", ""),
            vpn_authorized_group_id=get("vpn_authorized_group_id", ""),
            vpn_client_cidr=get("vpn_client_cidr", "10.30.0.0/22"),
            sizing=sizing,
        )
        cfg.validate()
        return cfg

    @classmethod
    def from_node(cls, node: Node, keys: Optional[List[str]] = None) -> "AegisConfig":
        names = keys or [f for f in cls.__dataclass_fields__ if f != "sizing"] + list(PROFILES["lean"])
        return cls.from_mapping({name: node.try_get_context(name) for name in names})

    def validate(self) -> None:
        missing = [
            name for name in (
                "domain_name", "alb_certificate_arn", "cognito_domain_prefix",
                "bedrock_model_id", "image_tag",
            )
            if not getattr(self, name)
        ]
        if missing:
            raise ConfigError(
                "Missing required context: " + ", ".join(missing)
                + ". Set them in cdk.json or pass -c key=value (see infra/README.md)."
            )
        if len(self.availability_zones) < int(self.size("az_count")):
            raise ConfigError("availability_zones must list at least az_count zones")
        if not self.bedrock_model_regions:
            raise ConfigError("bedrock_model_regions must list the Regions the inference profile routes to")
        if self.api_target_protocol not in ("HTTP", "HTTPS"):
            raise ConfigError("api_target_protocol must be HTTP or HTTPS")
        if self.vpn_enabled and not self.vpn_authorized_group_id:
            raise ConfigError("vpn_authorized_group_id is required: Client VPN access is limited to one IdP group")
        ipaddress.ip_network(self.vpc_cidr)
        ipaddress.ip_network(self.vpn_client_cidr)
        for name in LAMBDA_NAMES:
            path = self.lambda_asset(name)
            if not path.is_dir():
                raise ConfigError(
                    f"Lambda source {path} does not exist. Build the backend Lambdas first "
                    "or point lambda_asset_root at their build output."
                )
