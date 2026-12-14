"""Cognito user pool: admin-created users, MFA required, password + WebAuthn custom challenge."""

from __future__ import annotations

from aws_cdk import CfnOutput, Duration, RemovalPolicy, Stack
from aws_cdk import aws_cognito as cognito
from aws_cdk import aws_kms as kms
from aws_cdk import aws_lambda as lambda_
from constructs import Construct

from ..common import suppress, vpc_function
from ..config import AegisConfig
from .data import DataStack
from .network import NetworkStack

GROUPS = (("admin", 1, "Manage users, call list, streams and settings"),
          ("operator", 2, "Acknowledge, assign and resolve alerts; use the assistant"),
          ("viewer", 3, "Read-only dashboards"))


class AuthStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, network: NetworkStack,
                 data: DataStack, logs_key: kms.IKey, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)
        env = {**data.db_environment(), "WEBAUTHN_RP_ID": cfg.domain_name,
               "WEBAUTHN_ORIGIN": f"https://{cfg.domain_name}"}

        def trigger(name: str) -> lambda_.Function:
            fn = vpc_function(
                self, name.title().replace("_", ""),
                cfg=cfg, code=lambda_.Code.from_asset(str(cfg.lambda_asset(name))),
                vpc=network.vpc, security_group=network.lambda_sg, logs_key=logs_key,
                environment=env, timeout=Duration.seconds(5), memory_mib=256, reserved=False,
            )
            data.grant_runtime(fn)
            return fn

        triggers = cognito.UserPoolTriggers(
            define_auth_challenge=trigger("auth_define_challenge"),
            create_auth_challenge=trigger("auth_create_challenge"),
            verify_auth_challenge_response=trigger("auth_verify_challenge"),
        )

        email_mfa = bool(cfg.ses_from_email)
        email = None
        if email_mfa:
            email = cognito.UserPoolEmail.with_ses(from_email=cfg.ses_from_email, ses_region=cfg.region)

        plan = cognito.FeaturePlan.PLUS if cfg.cognito_feature_plan == "PLUS" else cognito.FeaturePlan.ESSENTIALS
        self.user_pool = cognito.UserPool(
            self, "Users",
            user_pool_name=f"{cfg.prefix}-users",
            self_sign_up_enabled=False,
            sign_in_aliases=cognito.SignInAliases(username=True, email=True),
            sign_in_case_sensitive=False,
            standard_attributes=cognito.StandardAttributes(
                email=cognito.StandardAttribute(required=True, mutable=True),
                phone_number=cognito.StandardAttribute(required=False, mutable=True),
            ),
            mfa=cognito.Mfa.REQUIRED,
            mfa_second_factor=cognito.MfaSecondFactor(otp=True, sms=cfg.sms_mfa, email=email_mfa),
            email=email,
            password_policy=cognito.PasswordPolicy(
                min_length=14, require_digits=True, require_lowercase=True, require_uppercase=True,
                require_symbols=True, temp_password_validity=Duration.days(3), password_history_size=6,
            ),
            account_recovery=cognito.AccountRecovery.EMAIL_ONLY,
            feature_plan=plan,
            standard_threat_protection_mode=(cognito.StandardThreatProtectionMode.FULL_FUNCTION
                                             if plan == cognito.FeaturePlan.PLUS else None),
            device_tracking=cognito.DeviceTracking(challenge_required_on_new_device=True,
                                                   device_only_remembered_on_user_prompt=True),
            lambda_triggers=triggers,
            deletion_protection=True,
            removal_policy=RemovalPolicy.RETAIN,
        )

        for name, precedence, description in GROUPS:
            cognito.CfnUserPoolGroup(self, f"Group{name.title()}", user_pool_id=self.user_pool.user_pool_id,
                                     group_name=name, precedence=precedence, description=description)

        self.domain = self.user_pool.add_domain(
            "Domain",
            cognito_domain=cognito.CognitoDomainOptions(domain_prefix=cfg.cognito_domain_prefix),
            managed_login_version=cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
        )

        token_validity = dict(
            access_token_validity=Duration.hours(8),
            id_token_validity=Duration.hours(8),
            refresh_token_validity=Duration.hours(12),
            enable_token_revocation=True,
            prevent_user_existence_errors=True,
            auth_flows=cognito.AuthFlow(user_srp=True, custom=True),
        )
        scopes = [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE]
        # Confidential client the ALB authenticate-cognito action uses.
        self.alb_client = self.user_pool.add_client(
            "AlbClient",
            generate_secret=True,
            o_auth=cognito.OAuthSettings(
                flows=cognito.OAuthFlows(authorization_code_grant=True),
                scopes=scopes,
                callback_urls=[f"https://{cfg.domain_name}/oauth2/idpresponse"],
                logout_urls=[f"https://{cfg.domain_name}/"],
            ),
            **token_validity,
        )
        # Public browser client: authorization code + PKCE, no secret.
        self.web_client = self.user_pool.add_client(
            "WebClient",
            generate_secret=False,
            o_auth=cognito.OAuthSettings(
                flows=cognito.OAuthFlows(authorization_code_grant=True),
                scopes=scopes,
                callback_urls=[f"https://{cfg.domain_name}/auth/callback"],
                logout_urls=[f"https://{cfg.domain_name}/"],
            ),
            **token_validity,
        )
        for cid, client in (("AlbBranding", self.alb_client), ("WebBranding", self.web_client)):
            cognito.CfnManagedLoginBranding(self, cid, user_pool_id=self.user_pool.user_pool_id,
                                            client_id=client.user_pool_client_id, use_cognito_provided_values=True)

        CfnOutput(self, "UserPoolId", value=self.user_pool.user_pool_id)
        CfnOutput(self, "WebClientId", value=self.web_client.user_pool_client_id)

        if plan != cognito.FeaturePlan.PLUS:
            reason = ("Threat protection needs the Cognito Plus tier (about 4x the MAU price); "
                      "MFA is mandatory anyway. Set cognito_feature_plan=PLUS to enable it.")
            suppress(self.user_pool, [("AwsSolutions-COG3", reason), ("AwsSolutions-COG8", reason)])
        suppress(self.user_pool, [("AwsSolutions-IAM5", "Cognito SMS role from CDK: sns:Publish on * is required for SMS MFA to arbitrary numbers.")])
