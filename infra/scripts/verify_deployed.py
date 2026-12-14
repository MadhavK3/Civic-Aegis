#!/usr/bin/env python3
"""Read-only checks that deployed CIVIC-AEGIS resources still match the security design.

Run after each deployment stage, with the same profile you deployed with:

    python scripts/verify_deployed.py --profile aegis-admin --region ap-south-1 --stage network
    python scripts/verify_deployed.py --profile aegis-admin --stage all

It only calls Describe/List/Get APIs. Exit code 1 means at least one check failed.
"""

from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass
from typing import Callable, Dict, Iterable, List, Optional

import boto3
from botocore.exceptions import BotoCoreError, ClientError


@dataclass
class Result:
    stage: str
    name: str
    ok: bool
    detail: str = ""


class Verifier:
    def __init__(self, session: "boto3.session.Session", prefix: str = "aegis",
                 clients: Optional[Dict[str, object]] = None) -> None:
        self.session = session
        self.prefix = prefix
        self._clients: Dict[str, object] = dict(clients or {})
        self.results: List[Result] = []

    def client(self, name: str):
        if name not in self._clients:
            self._clients[name] = self.session.client(name)
        return self._clients[name]

    def record(self, stage: str, name: str, ok: bool, detail: str = "") -> None:
        self.results.append(Result(stage, name, bool(ok), detail))

    # ---- helpers ---------------------------------------------------------
    def vpc_id(self) -> Optional[str]:
        vpcs = self.client("ec2").describe_vpcs(Filters=[{"Name": "tag:project", "Values": [self.prefix]}])["Vpcs"]
        return vpcs[0]["VpcId"] if vpcs else None

    # ---- stages ------------------------------------------------------------
    def check_network(self) -> None:
        ec2 = self.client("ec2")
        vpc = self.vpc_id()
        self.record("network", "VPC exists (tag project)", vpc is not None, vpc or "not found")
        if not vpc:
            return
        flt = [{"Name": "vpc-id", "Values": [vpc]}]
        subnets = ec2.describe_subnets(Filters=flt)["Subnets"]
        public_ip = [s["SubnetId"] for s in subnets if s.get("MapPublicIpOnLaunch")]
        self.record("network", "No subnet assigns public IPs", not public_ip, ", ".join(public_ip))
        logs = ec2.describe_flow_logs(Filters=[{"Name": "resource-id", "Values": [vpc]}])["FlowLogs"]
        self.record("network", "VPC flow logs active", any(f.get("FlowLogStatus") == "ACTIVE" for f in logs))
        endpoints = ec2.describe_vpc_endpoints(Filters=flt)["VpcEndpoints"]
        names = {e["ServiceName"].split(".", 3)[-1] for e in endpoints if e.get("State", "").lower() == "available"}
        for wanted in ("s3", "secretsmanager", "kms", "logs"):
            self.record("network", f"VPC endpoint {wanted}", wanted in names)
        open_rules = []
        for group in ec2.describe_security_groups(Filters=flt)["SecurityGroups"]:
            for perm in group.get("IpPermissions", []):
                if any(r.get("CidrIp") == "0.0.0.0/0" for r in perm.get("IpRanges", [])) or \
                   any(r.get("CidrIpv6") == "::/0" for r in perm.get("Ipv6Ranges", [])):
                    open_rules.append(group["GroupId"])
        self.record("network", "No security group ingress from the internet", not open_rules, ", ".join(open_rules))

    def check_security(self) -> None:
        trails = self.client("cloudtrail").describe_trails()["trailList"]
        mine = [t for t in trails if t["Name"].startswith(self.prefix)]
        self.record("security", "CloudTrail with log file validation and KMS",
                    any(t.get("LogFileValidationEnabled") and t.get("KmsKeyId") for t in mine))
        detectors = self.client("guardduty").list_detectors()["DetectorIds"]
        self.record("security", "GuardDuty detector", bool(detectors))
        try:
            self.client("securityhub").describe_hub()
            self.record("security", "Security Hub enabled", True)
        except ClientError as exc:
            self.record("security", "Security Hub enabled", False, exc.response["Error"]["Code"])

    def check_data(self) -> None:
        rds = self.client("rds")
        try:
            cluster = rds.describe_db_clusters(DBClusterIdentifier=f"{self.prefix}-aurora")["DBClusters"][0]
        except ClientError as exc:
            self.record("data", "Aurora cluster exists", False, exc.response["Error"]["Code"])
            return
        self.record("data", "Aurora storage encrypted with KMS", cluster.get("StorageEncrypted") and cluster.get("KmsKeyId"))
        self.record("data", "Aurora deletion protection", cluster.get("DeletionProtection"))
        self.record("data", "Aurora IAM database auth", cluster.get("IAMDatabaseAuthenticationEnabled"))
        public = []
        for member in cluster.get("DBClusterMembers", []):
            ident = member["DBInstanceIdentifier"]
            inst = rds.describe_db_instances(DBInstanceIdentifier=ident)["DBInstances"][0]
            if inst.get("PubliclyAccessible"):
                public.append(ident)
        self.record("data", "No Aurora instance publicly accessible", not public, ", ".join(public))
        caches = self.client("elasticache").describe_serverless_caches(
            ServerlessCacheName=f"{self.prefix}-state")["ServerlessCaches"]
        self.record("data", "Valkey serverless with KMS and user group",
                    bool(caches) and bool(caches[0].get("KmsKeyId")) and bool(caches[0].get("UserGroupId")))

    def check_auth(self) -> None:
        idp = self.client("cognito-idp")
        pools = [p for p in idp.list_user_pools(MaxResults=60)["UserPools"] if p["Name"] == f"{self.prefix}-users"]
        self.record("auth", "Cognito user pool exists", bool(pools))
        if not pools:
            return
        pool = idp.describe_user_pool(UserPoolId=pools[0]["Id"])["UserPool"]
        self.record("auth", "MFA required", pool.get("MfaConfiguration") == "ON", pool.get("MfaConfiguration", ""))
        self.record("auth", "Self sign-up disabled",
                    pool.get("AdminCreateUserConfig", {}).get("AllowAdminCreateUserOnly") is True)
        triggers = pool.get("LambdaConfig", {})
        self.record("auth", "WebAuthn custom challenge triggers",
                    all(k in triggers for k in ("DefineAuthChallenge", "CreateAuthChallenge", "VerifyAuthChallengeResponse")))

    def check_ingest(self) -> None:
        stream = self.client("kinesis").describe_stream_summary(StreamName=f"{self.prefix}-telemetry")
        summary = stream["StreamDescriptionSummary"]
        self.record("ingest", "Kinesis KMS encrypted", summary.get("EncryptionType") == "KMS")
        self.record("ingest", "Kinesis on-demand", summary.get("StreamModeDetails", {}).get("StreamMode") == "ON_DEMAND")

    def check_notify(self) -> None:
        sqs = self.client("sqs")
        urls = sqs.list_queues(QueueNamePrefix=f"{self.prefix.capitalize()}-notify-CriticalAlerts").get("QueueUrls", [])
        main = [u for u in urls if "Dlq" not in u]
        self.record("notify", "critical-alerts queue exists", bool(main))
        if main:
            attrs = sqs.get_queue_attributes(QueueUrl=main[0], AttributeNames=["All"])["Attributes"]
            self.record("notify", "critical-alerts is FIFO", attrs.get("FifoQueue") == "true")
            self.record("notify", "critical-alerts has a DLQ", "RedrivePolicy" in attrs)
            self.record("notify", "critical-alerts KMS encrypted", bool(attrs.get("KmsMasterKeyId")))

    def check_ai(self) -> None:
        guardrails = self.client("bedrock").list_guardrails()["guardrails"]
        self.record("ai", "Bedrock guardrail exists", any(g["name"] == f"{self.prefix}-assistant" for g in guardrails))
        try:
            config = self.client("bedrock").get_model_invocation_logging_configuration().get("loggingConfig")
        except ClientError:
            config = None
        self.record("ai", "Model invocation logging off", not config)
        vpc = self.vpc_id()
        endpoints = self.client("ec2").describe_vpc_endpoints(
            Filters=[{"Name": "vpc-id", "Values": [vpc or "none"]}])["VpcEndpoints"]
        runtime = [e for e in endpoints if e["ServiceName"].endswith(".bedrock-runtime")]
        self.record("ai", "bedrock-runtime endpoint with a restrictive policy",
                    bool(runtime) and all('"*"' not in e.get("PolicyDocument", '"*"').replace('"Principal":"*"', "")
                                          .replace('"Principal": "*"', "") for e in runtime))

    def check_app(self) -> None:
        elb = self.client("elbv2")
        vpc = self.vpc_id()
        balancers = [b for b in elb.describe_load_balancers()["LoadBalancers"] if b.get("VpcId") == vpc]
        self.record("app", "Load balancer present", bool(balancers))
        facing = [b["LoadBalancerName"] for b in balancers if b.get("Scheme") != "internal"]
        self.record("app", "Every load balancer is internal", not facing, ", ".join(facing))
        waf = self.client("wafv2")
        for balancer in balancers:
            acl = waf.get_web_acl_for_resource(ResourceArn=balancer["LoadBalancerArn"]).get("WebACL")
            self.record("app", f"WAF on {balancer['LoadBalancerName']}", bool(acl))

    def check_vpn(self) -> None:
        endpoints = self.client("ec2").describe_client_vpn_endpoints()["ClientVpnEndpoints"]
        vpc = self.vpc_id()
        mine = [e for e in endpoints if e.get("VpcId") == vpc]
        self.record("vpn", "Client VPN endpoint exists", bool(mine))
        for endpoint in mine:
            kinds = {a["Type"] for a in endpoint.get("AuthenticationOptions", [])}
            self.record("vpn", "Client VPN split tunnel", endpoint.get("SplitTunnel") is True)
            self.record("vpn", "Client VPN mutual TLS + SAML",
                        kinds == {"certificate-authentication", "federated-authentication"}, ", ".join(sorted(kinds)))
            self.record("vpn", "Client VPN connection logging", endpoint.get("ConnectionLogOptions", {}).get("Enabled") is True)

    STAGES: Dict[str, str] = {
        "network": "check_network", "security": "check_security", "data": "check_data", "auth": "check_auth",
        "ingest": "check_ingest", "notify": "check_notify", "ai": "check_ai", "app": "check_app", "vpn": "check_vpn",
    }

    def run(self, stages: Iterable[str]) -> List[Result]:
        for stage in stages:
            check: Callable[[], None] = getattr(self, self.STAGES[stage])
            try:
                check()
            except (ClientError, BotoCoreError) as exc:
                self.record(stage, "stage check", False, str(exc))
        return self.results


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--profile", help="AWS CLI profile (SSO admin role, never root)")
    parser.add_argument("--region", default="ap-south-1")
    parser.add_argument("--prefix", default="aegis")
    parser.add_argument("--stage", default="all", choices=["all", *Verifier.STAGES])
    args = parser.parse_args(argv)

    session = boto3.session.Session(profile_name=args.profile, region_name=args.region)
    stages = list(Verifier.STAGES) if args.stage == "all" else [args.stage]
    results = Verifier(session, args.prefix).run(stages)
    for r in results:
        print(f"[{'PASS' if r.ok else 'FAIL'}] {r.stage:9} {r.name}" + (f"  ({r.detail})" if r.detail else ""))
    failed = sum(not r.ok for r in results)
    print(f"\n{len(results) - failed} passed, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
