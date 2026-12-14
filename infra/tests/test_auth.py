from __future__ import annotations

from aws_cdk.assertions import Match

from .conftest import synth
from .helpers import props, resources, template


def test_admin_only_users_and_mfa_required(stacks):
    t = template(stacks.auth)
    t.has_resource_properties("AWS::Cognito::UserPool", {
        "AdminCreateUserConfig": Match.object_like({"AllowAdminCreateUserOnly": True}),
        "MfaConfiguration": "ON",
        "EnabledMfas": Match.array_with(["SMS_MFA", "SOFTWARE_TOKEN_MFA"]),
        "Policies": {"PasswordPolicy": Match.object_like({"MinimumLength": 14})},
        "DeletionProtection": "ACTIVE",
    })


def test_password_plus_webauthn_custom_challenge_triggers(stacks):
    config = props(next(iter(resources(stacks.auth, "AWS::Cognito::UserPool").values())))["LambdaConfig"]
    for key in ("DefineAuthChallenge", "CreateAuthChallenge", "VerifyAuthChallengeResponse"):
        assert key in config


def test_three_role_groups(stacks):
    names = sorted(props(g)["GroupName"] for g in resources(stacks.auth, "AWS::Cognito::UserPoolGroup").values())
    assert names == ["admin", "operator", "viewer"]


def test_clients_alb_confidential_and_browser_pkce(stacks):
    clients = [props(c) for c in resources(stacks.auth, "AWS::Cognito::UserPoolClient").values()]
    alb = next(c for c in clients if c.get("GenerateSecret"))
    web = next(c for c in clients if not c.get("GenerateSecret"))
    assert alb["CallbackURLs"] == ["https://aegis.internal/oauth2/idpresponse"]
    for client in (alb, web):
        assert client["AllowedOAuthFlows"] == ["code"]
        assert "implicit" not in client["AllowedOAuthFlows"]
        assert client["EnableTokenRevocation"] is True
        assert client["PreventUserExistenceErrors"] == "ENABLED"


def test_managed_login_domain(stacks):
    t = template(stacks.auth)
    t.has_resource_properties("AWS::Cognito::UserPoolDomain", {"Domain": "aegis-test", "ManagedLoginVersion": 2})
    t.resource_count_is("AWS::Cognito::ManagedLoginBranding", 2)


def test_email_otp_only_when_ses_sender_configured(lambda_root):
    with_email = synth(lambda_root, "lean", ses_from_email="no-reply@example.com")
    template(with_email.auth).has_resource_properties("AWS::Cognito::UserPool", {
        "EnabledMfas": Match.array_with(["EMAIL_OTP"])})
