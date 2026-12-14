# CIVIC-AEGIS AWS Infrastructure (CDK)

AWS CDK v2 (Python) infrastructure for CIVIC-AEGIS.

## Profiles

- `lean` (default): 2 AZs, single NAT gateway, no Network Firewall, Aurora Serverless v2 (0-4 ACU with 30-min auto-pause, no RDS Proxy), ElastiCache Serverless Valkey, 1-4 Fargate tasks (Bedrock runs inside `api`), 1 Client VPN subnet.
- `prod`: 3 AZs, Network Firewall egress allow-list, Aurora Serverless v2 (0.5-16 ACU, reader + RDS Proxy), separate `ai-gateway` Fargate service, 2 Client VPN subnets.

## Before Deploying

1. Do not deploy with root credentials. Create an IAM Identity Center user or an admin IAM role, and configure an AWS CLI profile (e.g. `aegis-admin`).
2. Set required values in `cdk.json` or pass `-c key=value`: `account`, `image_tag`, `alb_certificate_arn`, `cognito_domain_prefix`, and (if enabling Client VPN) `vpn_server_certificate_arn`, `vpn_client_root_certificate_arn`, `vpn_saml_provider_arn`, `vpn_authorized_group_id`.

## Commands

```powershell
# Run offline unit + cdk-nag + synth tests
cd infra
.\.venv\Scripts\python.exe -m pytest -q

# Bootstrap and deploy (using admin profile)
npx cdk bootstrap --profile aegis-admin
npx cdk deploy --all --profile aegis-admin -c profile=lean

# Verify deployed resources (read-only)
.\.venv\Scripts\python.exe scripts\verify_deployed.py --profile aegis-admin --region ap-south-1 --stage all
```
