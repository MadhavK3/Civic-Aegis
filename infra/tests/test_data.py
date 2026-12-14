from __future__ import annotations

from aws_cdk.assertions import Match

from .helpers import props, resources, template


def test_aurora_is_private_encrypted_protected_and_iam_auth(stacks):
    t = template(stacks.data)
    t.has_resource_properties("AWS::RDS::DBCluster", {
        "Engine": "aurora-postgresql",
        "StorageEncrypted": True,
        "KmsKeyId": Match.any_value(),
        "DeletionProtection": True,
        "EnableIAMDatabaseAuthentication": True,
        "BackupRetentionPeriod": 35,
        "EnableCloudwatchLogsExports": ["postgresql"],
    })
    t.all_resources_properties("AWS::RDS::DBInstance", {"PubliclyAccessible": False})
    t.has_resource_properties("AWS::RDS::DBClusterParameterGroup", {"Parameters": Match.object_like({"rds.force_ssl": "1"})})


def test_lean_scales_to_zero_with_single_writer_and_no_proxy(lean):
    t = template(lean.data)
    t.has_resource_properties("AWS::RDS::DBCluster", {"ServerlessV2ScalingConfiguration": {
        "MinCapacity": 0, "MaxCapacity": 4, "SecondsUntilAutoPause": 1800}})
    t.resource_count_is("AWS::RDS::DBInstance", 1)
    t.resource_count_is("AWS::RDS::DBProxy", 0)


def test_prod_has_reader_and_iam_tls_proxy(prod):
    t = template(prod.data)
    t.resource_count_is("AWS::RDS::DBInstance", 2)
    t.has_resource_properties("AWS::RDS::DBProxy", {
        "RequireTLS": True,
        "Auth": [Match.object_like({"IAMAuth": "REQUIRED"})],
    })


def test_valkey_serverless_encrypted_with_password_users(stacks):
    t = template(stacks.data)
    t.has_resource_properties("AWS::ElastiCache::ServerlessCache", {
        "Engine": "valkey", "KmsKeyId": Match.any_value(), "UserGroupId": Match.any_value(),
    })
    users = [props(u) for u in resources(stacks.data, "AWS::ElastiCache::User").values()]
    default = next(u for u in users if u["UserName"] == "default")
    assert default["AccessString"] == "off -@all"
    assert all(u["AuthenticationMode"]["Type"] == "password" for u in users)


def test_database_ports_open_only_to_app_security_groups(stacks):
    for body in resources(stacks.data, "AWS::EC2::SecurityGroupIngress").values():
        p = props(body)
        assert "SourceSecurityGroupId" in p and "CidrIp" not in p


def test_secrets_use_customer_key_and_db_secret_rotates(stacks):
    t = template(stacks.data)
    t.all_resources_properties("AWS::SecretsManager::Secret", {"KmsKeyId": Match.any_value()})
    t.resource_count_is("AWS::SecretsManager::RotationSchedule", 1)
