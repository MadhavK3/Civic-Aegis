"""Internal ALB (WAF + Cognito), ECS Fargate services and the private web bundle bucket.

Static files: the ALB forwards to the ENIs of an S3 *interface* endpoint, and the bucket
only answers requests that arrive through that endpoint. The bucket name equals the site
host name, because S3 routes on the Host header.
"""

from __future__ import annotations

from typing import Dict, List, Optional

from aws_cdk import CfnOutput, Duration, RemovalPolicy, Stack
from aws_cdk import aws_certificatemanager as acm
from aws_cdk import aws_cognito as cognito
from aws_cdk import aws_ec2 as ec2
from aws_cdk import aws_ecr as ecr
from aws_cdk import aws_ecs as ecs
from aws_cdk import aws_elasticloadbalancingv2 as elbv2
from aws_cdk import aws_elasticloadbalancingv2_actions as elbv2_actions
from aws_cdk import aws_elasticloadbalancingv2_targets as targets
from aws_cdk import aws_iam as iam
from aws_cdk import aws_kms as kms
from aws_cdk import aws_route53 as route53
from aws_cdk import aws_route53_targets as route53_targets
from aws_cdk import aws_s3 as s3
from aws_cdk import aws_wafv2 as wafv2
from aws_cdk import custom_resources as cr
from constructs import Construct

from ..common import access_log_bucket, log_group, suppress
from ..config import AegisConfig
from .ai import AiStack
from .auth import AuthStack
from .data import DataStack
from .network import NetworkStack


class AppStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, network: NetworkStack,
                 data: DataStack, auth: AuthStack, ai: AiStack, repositories: Dict[str, ecr.IRepository],
                 data_key: kms.IKey, logs_key: kms.IKey, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        self.cfg = cfg
        self.network = network
        self.logs_key = logs_key
        vpc = network.vpc
        app_subnets = ec2.SubnetSelection(subnet_group_name="app")

        # ---- load balancer -------------------------------------------------
        self.access_logs = access_log_bucket(self, "AlbAccessLogs")
        self.alb = elbv2.ApplicationLoadBalancer(
            self, "Alb",
            vpc=vpc,
            internet_facing=False,
            vpc_subnets=app_subnets,
            security_group=network.alb_sg,
            drop_invalid_header_fields=True,
            deletion_protection=True,
        )
        self.alb.log_access_logs(self.access_logs, prefix="alb")
        certificate = acm.Certificate.from_certificate_arn(self, "Certificate", cfg.alb_certificate_arn)
        self.listener = self.alb.add_listener(
            "Https", port=443, protocol=elbv2.ApplicationProtocol.HTTPS, certificates=[certificate],
            ssl_policy=elbv2.SslPolicy.RECOMMENDED_TLS, open=False,
            default_action=elbv2.ListenerAction.fixed_response(404, content_type="text/plain", message_body="Not found"),
        )
        self._waf()

        # ---- services --------------------------------------------------------
        self.cluster = ecs.Cluster(self, "Cluster", vpc=vpc,
                                   container_insights_v2=ecs.ContainerInsights.ENABLED)
        common_env = {
            **data.db_environment(),
            "AWS_DEPLOYMENT": "true",
            "ALB_ARN": self.alb.load_balancer_arn,
            "COGNITO_USER_POOL_ID": auth.user_pool.user_pool_id,
            "COGNITO_CLIENT_ID": auth.alb_client.user_pool_client_id,
            "KMS_KEY_ID": data_key.key_arn,
            "CORS_ORIGINS": f"https://{cfg.domain_name}",
            "SERVER_HOST": "0.0.0.0",
            "SERVER_PORT": str(cfg.api_container_port),
        }

        separate_ai = bool(cfg.size("separate_ai_gateway"))
        api_env = dict(common_env)
        if separate_ai:
            self.cluster.add_default_cloud_map_namespace(name=f"svc.{cfg.domain_name}", vpc=vpc)
            scheme = cfg.api_target_protocol.lower()
            api_env["AI_GATEWAY_URL"] = f"{scheme}://ai-gateway.svc.{cfg.domain_name}:{cfg.api_container_port}"
        else:
            # Lean: the Bedrock provider and placeholder vault run inside the api process.
            api_env.update(ai.environment())

        self.api_service = self._service(
            "Api", repositories["api"], api_env, network.api_sg, data,
            min_tasks=int(cfg.size("api_min_tasks")), max_tasks=int(cfg.size("api_max_tasks")),
        )
        self.api_service.task_definition.task_role.add_to_principal_policy(iam.PolicyStatement(
            sid="ManageUsers",
            actions=["cognito-idp:AdminCreateUser", "cognito-idp:AdminDisableUser", "cognito-idp:AdminEnableUser",
                     "cognito-idp:AdminDeleteUser", "cognito-idp:AdminGetUser", "cognito-idp:ListUsers",
                     "cognito-idp:AdminAddUserToGroup", "cognito-idp:AdminRemoveUserFromGroup",
                     "cognito-idp:AdminListGroupsForUser", "cognito-idp:AdminUserGlobalSignOut",
                     "cognito-idp:AdminResetUserPassword", "cognito-idp:AdminUpdateUserAttributes"],
            resources=[auth.user_pool.user_pool_arn],
        ))
        data_key.grant_encrypt_decrypt(self.api_service.task_definition.task_role)

        self.ai_service: Optional[ecs.FargateService] = None
        if separate_ai:
            self.ai_service = self._service(
                "AiGateway", repositories["ai-gateway"], {**common_env, **ai.environment()}, network.ai_sg, data,
                min_tasks=1, max_tasks=max(2, int(cfg.size("api_max_tasks")) // 2), cloud_map_name="ai-gateway",
            )
            self.ai_service.task_definition.task_role.add_managed_policy(ai.invoke_policy)
        else:
            self.api_service.task_definition.task_role.add_managed_policy(ai.invoke_policy)

        self.api_target = elbv2.ApplicationTargetGroup(
            self, "ApiTargets",
            vpc=vpc,
            port=cfg.api_container_port,
            protocol=elbv2.ApplicationProtocol[cfg.api_target_protocol],
            target_type=elbv2.TargetType.IP,
            targets=[self.api_service],
            health_check=elbv2.HealthCheck(path="/api/health", protocol=elbv2.Protocol[cfg.api_target_protocol],
                                           healthy_http_codes="200"),
            deregistration_delay=Duration.seconds(30),
            stickiness_cookie_duration=Duration.hours(1),  # keeps a WebSocket's reconnects on one task
        )

        # ---- static web bundle ----------------------------------------------
        self.web_target = self._web_bucket()

        # ---- listener rules: every path requires a Cognito session ----------
        def authenticate(next_action: elbv2.ListenerAction) -> elbv2.ListenerAction:
            return elbv2_actions.AuthenticateCognitoAction(
                user_pool=auth.user_pool, user_pool_client=auth.alb_client, user_pool_domain=auth.domain,
                scope="openid email profile", session_timeout=Duration.hours(8),
                on_unauthenticated_request=elbv2.UnauthenticatedAction.AUTHENTICATE,
                next=next_action,
            )

        self.listener.add_action("Api", priority=10,
                                 conditions=[elbv2.ListenerCondition.path_patterns(["/api/*", "/ws", "/ws/*"])],
                                 action=authenticate(elbv2.ListenerAction.forward([self.api_target])))
        self.listener.add_action("Index", priority=20,
                                 conditions=[elbv2.ListenerCondition.path_patterns(["/"])],
                                 action=authenticate(elbv2.ListenerAction.redirect(path="/index.html", permanent=False)))
        self.listener.add_action("Web", priority=30,
                                 conditions=[elbv2.ListenerCondition.path_patterns(["/*"])],
                                 action=authenticate(elbv2.ListenerAction.forward([self.web_target])))

        route53.ARecord(self, "SiteAlias", zone=network.zone,
                        target=route53.RecordTarget.from_alias(route53_targets.LoadBalancerTarget(self.alb)))

        CfnOutput(self, "SiteUrl", value=f"https://{cfg.domain_name}")
        CfnOutput(self, "WebBucket", value=self.web_bucket.bucket_name)

    # ------------------------------------------------------------------
    def _service(self, name: str, repository: ecr.IRepository, environment: Dict[str, str],
                 security_group: ec2.ISecurityGroup, data: DataStack, *, min_tasks: int, max_tasks: int,
                 cloud_map_name: Optional[str] = None) -> ecs.FargateService:
        cfg = self.cfg
        task = ecs.FargateTaskDefinition(
            self, f"{name}Task",
            cpu=int(cfg.size("api_cpu")),
            memory_limit_mib=int(cfg.size("api_memory_mib")),
            runtime_platform=ecs.RuntimePlatform(cpu_architecture=ecs.CpuArchitecture.X86_64,
                                                 operating_system_family=ecs.OperatingSystemFamily.LINUX),
        )
        task.add_container(
            "app",
            image=ecs.ContainerImage.from_ecr_repository(repository, tag=cfg.image_tag),
            environment=environment,
            port_mappings=[ecs.PortMapping(container_port=cfg.api_container_port)],
            logging=ecs.LogDrivers.aws_logs(stream_prefix=name.lower(),
                                            log_group=log_group(self, f"{name}Logs", cfg, self.logs_key)),
            readonly_root_filesystem=False,
            user="1000",
        )
        data.grant_runtime(task.task_role)
        service = ecs.FargateService(
            self, f"{name}Service",
            cluster=self.cluster,
            task_definition=task,
            desired_count=min_tasks,
            security_groups=[security_group],
            vpc_subnets=ec2.SubnetSelection(subnet_group_name="app"),
            assign_public_ip=False,
            circuit_breaker=ecs.DeploymentCircuitBreaker(rollback=True),
            min_healthy_percent=100,
            cloud_map_options=ecs.CloudMapOptions(name=cloud_map_name) if cloud_map_name else None,
        )
        scaling = service.auto_scale_task_count(min_capacity=min_tasks, max_capacity=max_tasks)
        scaling.scale_on_cpu_utilization(f"{name}Cpu", target_utilization_percent=60,
                                         scale_in_cooldown=Duration.minutes(5), scale_out_cooldown=Duration.minutes(1))
        suppress(task, [
            ("AwsSolutions-ECS2", "Only non-secret configuration is passed as environment; the Valkey password is read at startup from VALKEY_SECRET_ARN with the task role."),
            ("AwsSolutions-IAM5", "CDK grants: ECR pull (GetAuthorizationToken has no resource scope), KMS GenerateDataKey*, logs."),
        ])
        return service

    def _web_bucket(self) -> elbv2.ApplicationTargetGroup:
        cfg = self.cfg
        network = self.network
        logs_bucket = access_log_bucket(self, "WebAccessLogs")
        # Requests the ALB forwards to S3 are anonymous, and anonymous reads cannot use a KMS key,
        # so the bundle (public build output, no site data) is SSE-S3. Reads are still VPC-endpoint only.
        self.web_bucket = s3.Bucket(
            self, "Web",
            bucket_name=cfg.web_bucket,
            encryption=s3.BucketEncryption.S3_MANAGED,
            block_public_access=s3.BlockPublicAccess.BLOCK_ALL,
            enforce_ssl=True,
            versioned=True,
            server_access_logs_bucket=logs_bucket,
            server_access_logs_prefix="web/",
            removal_policy=RemovalPolicy.RETAIN,
        )
        endpoint = network.add_interface_endpoint(self, "s3-web", ec2.InterfaceVpcEndpointAwsService.S3,
                                                  private_dns=False)
        endpoint.add_to_policy(iam.PolicyStatement(
            principals=[iam.AnyPrincipal()], actions=["s3:GetObject"],
            resources=[self.web_bucket.arn_for_objects("*")]))
        self.web_bucket.add_to_resource_policy(iam.PolicyStatement(
            sid="ReadOnlyThroughVpcEndpoint",
            principals=[iam.AnyPrincipal()], actions=["s3:GetObject"],
            resources=[self.web_bucket.arn_for_objects("*")],
            conditions={"StringEquals": {"aws:SourceVpce": endpoint.vpc_endpoint_id}},
        ))
        count = int(cfg.size("interface_endpoint_az_count"))
        lookup = cr.AwsCustomResource(
            self, "S3EndpointIps",
            on_update=cr.AwsSdkCall(
                service="EC2", action="describeNetworkInterfaces",
                parameters={"NetworkInterfaceIds": endpoint.vpc_endpoint_network_interface_ids},
                physical_resource_id=cr.PhysicalResourceId.of(endpoint.vpc_endpoint_id),
                output_paths=[f"NetworkInterfaces.{i}.PrivateIpAddress" for i in range(count)],
            ),
            policy=cr.AwsCustomResourcePolicy.from_sdk_calls(resources=cr.AwsCustomResourcePolicy.ANY_RESOURCE),
            install_latest_aws_sdk=False,
        )
        ips: List[str] = [lookup.get_response_field(f"NetworkInterfaces.{i}.PrivateIpAddress") for i in range(count)]
        suppress(self, [
            ("AwsSolutions-IAM4", "AwsCustomResource provider Lambda uses AWSLambdaBasicExecutionRole."),
            ("AwsSolutions-IAM5", "ec2:DescribeNetworkInterfaces does not support resource-level permissions."),
            ("AwsSolutions-L1", "AwsCustomResource provider runtime is chosen by aws-cdk-lib."),
        ])
        return elbv2.ApplicationTargetGroup(
            self, "WebTargets",
            vpc=network.vpc,
            port=443,
            protocol=elbv2.ApplicationProtocol.HTTPS,
            target_type=elbv2.TargetType.IP,
            targets=[targets.IpTarget(ip, port=443) for ip in ips],
            health_check=elbv2.HealthCheck(path="/", protocol=elbv2.Protocol.HTTPS,
                                           healthy_http_codes="200,307,403,405"),
        )

    def _waf(self) -> None:
        cfg = self.cfg

        def visibility(metric: str) -> wafv2.CfnWebACL.VisibilityConfigProperty:
            return wafv2.CfnWebACL.VisibilityConfigProperty(
                cloud_watch_metrics_enabled=True, metric_name=metric, sampled_requests_enabled=True)

        def managed(name: str, priority: int) -> wafv2.CfnWebACL.RuleProperty:
            return wafv2.CfnWebACL.RuleProperty(
                name=name, priority=priority,
                override_action=wafv2.CfnWebACL.OverrideActionProperty(none={}),
                statement=wafv2.CfnWebACL.StatementProperty(managed_rule_group_statement=
                    wafv2.CfnWebACL.ManagedRuleGroupStatementProperty(vendor_name="AWS", name=name)),
                visibility_config=visibility(name),
            )

        self.web_acl = wafv2.CfnWebACL(
            self, "WebAcl",
            scope="REGIONAL",
            default_action=wafv2.CfnWebACL.DefaultActionProperty(allow={}),
            visibility_config=visibility(f"{cfg.prefix}-alb"),
            rules=[
                managed("AWSManagedRulesCommonRuleSet", 10),
                managed("AWSManagedRulesKnownBadInputsRuleSet", 20),
                managed("AWSManagedRulesAmazonIpReputationList", 30),
                wafv2.CfnWebACL.RuleProperty(
                    name="RatePerIp", priority=40,
                    action=wafv2.CfnWebACL.RuleActionProperty(block={}),
                    statement=wafv2.CfnWebACL.StatementProperty(rate_based_statement=
                        wafv2.CfnWebACL.RateBasedStatementProperty(limit=cfg.waf_rate_limit, aggregate_key_type="IP")),
                    visibility_config=visibility("RatePerIp"),
                ),
            ],
        )
        wafv2.CfnWebACLAssociation(self, "WebAclAlb", resource_arn=self.alb.load_balancer_arn,
                                   web_acl_arn=self.web_acl.attr_arn)
        waf_logs = log_group(self, "WafLogs", cfg, self.logs_key, name=f"aws-waf-logs-{cfg.prefix}")
        wafv2.CfnLoggingConfiguration(self, "WafLogging", resource_arn=self.web_acl.attr_arn,
                                      log_destination_configs=[waf_logs.log_group_arn])
