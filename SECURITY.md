# Security Policy

## Supported Versions

Only the `main` branch is actively supported and deployed.

## Reporting a Vulnerability

If you discover a security vulnerability, do not open a public GitHub issue.
Report it privately to the repository owner via GitHub Security Advisories.

## Deployment Security Controls

- Authentication is enforced via Amazon Cognito with self-sign-up disabled and TOTP MFA required.
- All HTTP traffic is redirected to HTTPS with strict security headers (HSTS, CSP, X-Frame-Options, nosniff).
- Host firewall (`ufw`) and intrusion prevention (`fail2ban`) are enabled, and SSH password authentication is disabled.
- AWS account IDs, regions, and credentials must never be committed to source control; store them in GitHub Secrets or AWS Secrets Manager.
