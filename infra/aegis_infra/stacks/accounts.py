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
            "AegisPeopleV2",
            user_pool_name=f"{cfg.prefix}-people-v2",
            # Anyone with the dashboard's address can register; the email code proves the address
            self_sign_up_enabled=True,
            sign_in_aliases=cognito.SignInAliases(email=True, phone=True),
            sign_in_case_sensitive=False,
            auto_verify=cognito.AutoVerifiedAttrs(email=True),
            standard_attributes=cognito.StandardAttributes(
                email=required,
                fullname=required,
                phone_number=cognito.StandardAttribute(required=False, mutable=True),
            ),
            account_recovery=cognito.AccountRecovery.EMAIL_ONLY,
            # Cognito's own sender: no SES set-up, about 50 emails a day
            email=cognito.UserPoolEmail.with_cognito(),
            user_verification=cognito.UserVerificationConfig(
                email_style=cognito.VerificationEmailStyle.CODE,
                email_subject="CIVIC-AEGIS: Verify your email address",
                email_body=(
                    '<div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:480px;margin:24px auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;background:#ffffff;color:#0f172a;">'
                    '<div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#2563eb;text-transform:uppercase;margin-bottom:8px;">CIVIC-AEGIS</div>'
                    '<h2 style="margin:0 0 12px;font-size:20px;font-weight:600;color:#0f172a;">Verify your email address</h2>'
                    '<p style="margin:0 0 20px;font-size:14px;line-height:1.5;color:#475569;">Use the verification code below to complete your CIVIC-AEGIS account registration. Your verification code is:</p>'
                    '<div style="text-align:center;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:8px;">'
                    '<span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:0.2em;color:#2563eb;user-select:all;-webkit-user-select:all;cursor:pointer;">{####}</span>'
                    '</div>'
                    '<p style="margin:0 0 20px;text-align:center;font-size:12px;color:#64748b;">Click or tap the code above to select and copy it.</p>'
                    '<p style="margin:0;font-size:12px;color:#64748b;">If you did not request this code, you can safely ignore this email.</p>'
                    '</div>'
                ),
            ),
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
