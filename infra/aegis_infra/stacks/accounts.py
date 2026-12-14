"""The Cognito user pool. A stack of its own, so it can be deployed without touching the server."""

from __future__ import annotations

from aws_cdk import CfnOutput, RemovalPolicy, Stack, aws_cognito as cognito
from constructs import Construct

from aegis_infra.config import AegisConfig


class AccountsStack(Stack):

    def __init__(self, scope: Construct, construct_id: str, *, cfg: AegisConfig, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        required = cognito.StandardAttribute(required=True, mutable=True)
        pool = cognito.UserPool(
            self,
            "AegisPeople",
            user_pool_name=f"{cfg.prefix}-people",
            # Anyone with the dashboard's address can register; the email code proves the address
            self_sign_up_enabled=True,
            sign_in_aliases=cognito.SignInAliases(email=True),
            sign_in_case_sensitive=False,
            auto_verify=cognito.AutoVerifiedAttrs(email=True),
            standard_attributes=cognito.StandardAttributes(email=required, fullname=required),
            account_recovery=cognito.AccountRecovery.EMAIL_ONLY,
            # Cognito's own sender: no SES set-up, about 50 emails a day
            email=cognito.UserPoolEmail.with_cognito(),
            enable_sms_role=True,
            mfa=cognito.Mfa.OFF,
            password_policy=cognito.PasswordPolicy(
                min_length=8, require_lowercase=False, require_uppercase=False,
                require_digits=False, require_symbols=False,
            ),
            removal_policy=RemovalPolicy.RETAIN,
        )
        # The backend is the only caller; it holds no secret, so these calls need no AWS credentials
        client = pool.add_client(
            "AegisBackend",
            generate_secret=False,
            auth_flows=cognito.AuthFlow(user_password=True),
            disable_o_auth=True,
            enable_token_revocation=True,
            prevent_user_existence_errors=True,
        )

        CfnOutput(self, "UserPoolId", value=pool.user_pool_id)
        CfnOutput(self, "UserPoolClientId", value=client.user_pool_client_id)
