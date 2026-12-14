"""Aurora PostgreSQL Serverless v2 (IAM auth) and Valkey serverless (TLS + password users)."""

from __future__ import annotations

from typing import Optional

from aws_cdk import CfnOutput, Duration, RemovalPolicy, Stack
from aws_cdk import aws_ec2 as ec2
from aws_cdk import aws_elasticache as elasticache
from aws_cdk import aws_iam as iam
from aws_cdk import aws_kms as kms
from aws_cdk import aws_rds as rds
from aws_cdk import aws_secretsmanager as secretsmanager
from constructs import Construct

from ..common import log_group, suppress
from ..config import AegisConfig
from .network import NetworkStack


class DataStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, network: NetworkStack,
                 data_key: kms.IKey, logs_key: kms.IKey, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        self.cfg = cfg
        vpc = network.vpc
        # Secrets get a key owned by this stack: CDK helpers (RDS Proxy, rotation) edit the key
        # policy of the secret's key, which must not reach back into the security stack.
        self.secrets_key = kms.Key(self, "SecretsKey", alias=f"alias/{cfg.prefix}/secrets",
                                   description="Secrets Manager: Aurora admin, Valkey passwords",
                                   enable_key_rotation=True, removal_policy=RemovalPolicy.RETAIN)
        data_subnets = ec2.SubnetSelection(subnet_group_name="data")
        self._security_groups(network)
        cluster_id = f"{cfg.prefix}-aurora"

        # Pre-create the export log group so it is KMS encrypted and has a retention.
        log_group(self, "AuroraLogs", cfg, logs_key, name=f"/aws/rds/cluster/{cluster_id}/postgresql")

        major = cfg.aurora_engine_version.split(".")[0]
        engine = rds.DatabaseClusterEngine.aurora_postgres(
            version=rds.AuroraPostgresEngineVersion.of(cfg.aurora_engine_version, major))
        params = rds.ParameterGroup(self, "AuroraParams", engine=engine, parameters={
            "rds.force_ssl": "1",
            "log_connections": "1",
            "log_disconnections": "1",
        })

        min_acu = float(cfg.size("aurora_min_acu"))
        pause_minutes = int(cfg.size("aurora_auto_pause_minutes"))
        readers = []
        if cfg.size("aurora_reader"):
            readers.append(rds.ClusterInstance.serverless_v2("reader", scale_with_writer=True,
                                                            publicly_accessible=False, auto_minor_version_upgrade=True))

        self.cluster = rds.DatabaseCluster(
            self, "Aurora",
            cluster_identifier=cluster_id,
            engine=engine,
            port=5432,
            parameter_group=params,
            writer=rds.ClusterInstance.serverless_v2("writer", publicly_accessible=False, auto_minor_version_upgrade=True),
            readers=readers,
            serverless_v2_min_capacity=min_acu,
            serverless_v2_max_capacity=float(cfg.size("aurora_max_acu")),
            serverless_v2_auto_pause_duration=Duration.minutes(pause_minutes) if min_acu == 0 and pause_minutes else None,
            vpc=vpc,
            vpc_subnets=data_subnets,
            security_groups=[self.db_sg],
            credentials=rds.Credentials.from_generated_secret("aegis_admin", encryption_key=self.secrets_key),
            default_database_name=cfg.db_name,
            storage_encrypted=True,
            storage_encryption_key=data_key,
            iam_authentication=True,
            deletion_protection=True,
            backup=rds.BackupProps(retention=Duration.days(cfg.backup_retention_days)),
            cloudwatch_logs_exports=["postgresql"],
            copy_tags_to_snapshot=True,
            removal_policy=RemovalPolicy.SNAPSHOT,
        )
        self.cluster.add_rotation_single_user(
            automatically_after=Duration.days(30),
            vpc_subnets=ec2.SubnetSelection(subnet_group_name="app"),
            security_group=network.lambda_sg,
            endpoint=network.endpoints.get("secretsmanager"),
        )

        self.proxy: Optional[rds.DatabaseProxy] = None
        if cfg.size("rds_proxy"):
            self.proxy = self.cluster.add_proxy(
                "Proxy",
                secrets=[self.cluster.secret],
                vpc=vpc,
                vpc_subnets=data_subnets,
                security_groups=[self.proxy_sg],
                iam_auth=True,
                require_tls=True,
            )
        # Lean connects straight to the writer with an IAM token: RDS Proxy bills a minimum of
        # 8 ACU-hours for Serverless v2, more than the database itself at this size.
        self.db_host = self.proxy.endpoint if self.proxy else self.cluster.cluster_endpoint.hostname

        self._valkey(network, data_key)

        CfnOutput(self, "DbHost", value=self.db_host)
        CfnOutput(self, "ValkeyHost", value=self.valkey_host)

        suppress(self.cluster, [
            ("AwsSolutions-RDS11", "Default port 5432 kept; the cluster is in isolated subnets reachable only from app security groups."),
            ("AwsSolutions-RDS10", "Deletion protection is on (CfnDBCluster.DeletionProtection); instance-level flag does not apply to Aurora."),
        ])
        suppress(self, [
            ("AwsSolutions-IAM4", "Hosted rotation Lambda (AWS SAR) uses AWS-managed execution policies."),
            ("AwsSolutions-IAM5", "Hosted rotation Lambda and proxy secret access scoped by CDK to this cluster's secret."),
        ])

    def _security_groups(self, network: NetworkStack) -> None:
        vpc = network.vpc
        self.db_sg = ec2.SecurityGroup(self, "DbSg", vpc=vpc, description="Aurora cluster", allow_all_outbound=False)
        self.proxy_sg = ec2.SecurityGroup(self, "DbProxySg", vpc=vpc, description="RDS Proxy", allow_all_outbound=True)
        self.cache_sg = ec2.SecurityGroup(self, "CacheSg", vpc=vpc, description="Valkey serverless cache",
                                          allow_all_outbound=False)
        apps = {"api": network.api_sg, "ai": network.ai_sg, "lambda": network.lambda_sg}
        for label, peer in apps.items():
            self.proxy_sg.add_ingress_rule(peer, ec2.Port.tcp(5432), f"Postgres via proxy from {label}")
            self.db_sg.add_ingress_rule(peer, ec2.Port.tcp(5432), f"Postgres (IAM auth) from {label}")
            self.cache_sg.add_ingress_rule(peer, ec2.Port.tcp_range(6379, 6380), f"Valkey TLS from {label}")
        self.db_sg.add_ingress_rule(self.proxy_sg, ec2.Port.tcp(5432), "Postgres from RDS Proxy")

    def grant_connect(self, grantee: iam.IGrantable) -> None:
        """rds-db:connect for the application database user, via proxy or direct writer."""
        if self.proxy:
            self.proxy.grant_connect(grantee, self.cfg.db_app_user)
        else:
            self.cluster.grant_connect(grantee, self.cfg.db_app_user)

    def db_environment(self) -> dict:
        return {
            "DB_HOST": self.db_host,
            "DB_PORT": "5432",
            "DB_NAME": self.cfg.db_name,
            "DB_USER": self.cfg.db_app_user,
            "DB_IAM_AUTH": "true",
            "DB_SSL": "require",
            "VALKEY_HOST": self.valkey_host,
            "VALKEY_PORT": self.valkey_port,
            "VALKEY_TLS": "true",
            "VALKEY_USER": self.valkey_user,
            "VALKEY_SECRET_ARN": self.valkey_secret.secret_arn,
        }

    def grant_runtime(self, grantee: iam.IGrantable) -> None:
        """Database login plus the Valkey password.

        Written as explicit principal-policy statements: the CDK `secret.grant_read` helper also
        edits the key policy in the security stack, which would make that stack depend on every
        consumer and close a dependency cycle.
        """
        self.grant_connect(grantee)
        grantee.grant_principal.add_to_principal_policy(iam.PolicyStatement(
            actions=["secretsmanager:GetSecretValue", "secretsmanager:DescribeSecret"],
            resources=[self.valkey_secret.secret_arn],
        ))
        grantee.grant_principal.add_to_principal_policy(iam.PolicyStatement(
            actions=["kms:Decrypt"],
            resources=[self.secrets_key.key_arn],
            conditions={"StringEquals": {"kms:ViaService": f"secretsmanager.{self.region}.amazonaws.com"}},
        ))

    def _valkey(self, network: NetworkStack, data_key: kms.IKey) -> None:
        cfg = self.cfg
        self.valkey_user = f"{cfg.prefix}-app"
        self.valkey_secret = secretsmanager.Secret(
            self, "ValkeySecret",
            description="Valkey passwords: `password` for the app user, `default_password` for the disabled default user",
            encryption_key=self.secrets_key,
            generate_secret_string=secretsmanager.SecretStringGenerator(
                secret_string_template='{"username": "%s"}' % self.valkey_user,
                generate_string_key="password",
                exclude_punctuation=True,
                password_length=64,
            ),
        )
        default_secret = secretsmanager.Secret(
            self, "ValkeyDefaultSecret",
            description="Password of the Valkey `default` user, which has every command disabled",
            encryption_key=self.secrets_key,
            generate_secret_string=secretsmanager.SecretStringGenerator(exclude_punctuation=True, password_length=64),
        )
        app_user = elasticache.CfnUser(
            self, "ValkeyAppUser",
            engine="valkey", user_id=self.valkey_user, user_name=self.valkey_user,
            access_string="on ~* &* +@all -@dangerous",
            authentication_mode={"Type": "password",
                                 "Passwords": [self.valkey_secret.secret_value_from_json("password").unsafe_unwrap()]},
        )
        default_user = elasticache.CfnUser(
            self, "ValkeyDefaultUser",
            engine="valkey", user_id=f"{cfg.prefix}-default-off", user_name="default",
            access_string="off -@all",
            authentication_mode={"Type": "password", "Passwords": [default_secret.secret_value.unsafe_unwrap()]},
        )
        group = elasticache.CfnUserGroup(self, "ValkeyUsers", engine="valkey", user_group_id=f"{cfg.prefix}-users",
                                         user_ids=[default_user.user_id, app_user.user_id])
        group.node.add_dependency(app_user)
        group.node.add_dependency(default_user)

        subnet_ids = [s.subnet_id for s in network.vpc.select_subnets(subnet_group_name="data").subnets]
        self.valkey = elasticache.CfnServerlessCache(
            self, "Valkey",
            engine="valkey",
            serverless_cache_name=f"{cfg.prefix}-state",
            major_engine_version=cfg.valkey_major_version,
            kms_key_id=data_key.key_arn,
            security_group_ids=[self.cache_sg.security_group_id],
            subnet_ids=subnet_ids,
            user_group_id=group.user_group_id,
            snapshot_retention_limit=7,
            cache_usage_limits=elasticache.CfnServerlessCache.CacheUsageLimitsProperty(
                data_storage=elasticache.CfnServerlessCache.DataStorageProperty(
                    unit="GB", maximum=int(cfg.size("valkey_max_data_gb"))),
                ecpu_per_second=elasticache.CfnServerlessCache.ECPUPerSecondProperty(
                    maximum=int(cfg.size("valkey_max_ecpu_per_second"))),
            ),
        )
        self.valkey.node.add_dependency(group)
        self.valkey_host = self.valkey.attr_endpoint_address
        self.valkey_port = self.valkey.attr_endpoint_port
        suppress(self.valkey_secret, [("AwsSolutions-SMG4", "Valkey RBAC passwords rotate by updating the CfnUser; no managed rotation exists for ElastiCache users.")])
        suppress(default_secret, [("AwsSolutions-SMG4", "Password of a user with every command disabled; never used to connect.")])
