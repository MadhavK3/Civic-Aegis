#!/usr/bin/env python3
"""
Deploys CIVIC-AEGIS from this working copy: AWS resources, the built dashboard, the backend
and the certificates. Safe to run again after any change.

    python infra/scripts/deploy.py                  # deploy
    python infra/scripts/deploy.py --accounts       # only the Cognito user pool, and print its ids
    python infra/scripts/deploy.py --delete-legacy  # deploy, then delete the old aegis-node server and its snapshot

The server needs no access to GitHub. Keys and certificates are kept in ~/.civic-aegis, never in the repo.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import tarfile
import time
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INFRA = ROOT / "infra"
HOME = Path.home() / ".civic-aegis"
REGION = os.environ.get("AWS_REGION", "ap-south-1")
PREFIX = "aegis"
STACK = f"{PREFIX}-lightsail"
ACCOUNTS_STACK = f"{PREFIX}-accounts"
KEY = HOME / "deploy_key"
REMOTE = "/opt/civic-aegis"
LEGACY_INSTANCE = "aegis-node"
LEGACY_SNAPSHOT = "aegis-node-before-redeploy"


def run(*args, **kwargs) -> str:
    args = [shutil.which(str(args[0])) or str(args[0]), *map(str, args[1:])]
    return subprocess.run(args, check=True, text=True, stdout=subprocess.PIPE, **kwargs).stdout


def aws(*args):
    out = run("aws", *args, "--region", REGION, "--output", "json")
    return json.loads(out) if out.strip() else {}


def aws_environment() -> dict:
    """CDK cannot read an `aws login` session itself, so it is handed the temporary keys."""
    keys = json.loads(run("aws", "configure", "export-credentials", "--format", "process"))
    env = {**os.environ, "AWS_REGION": REGION, "CDK_DEFAULT_REGION": REGION,
           "AWS_ACCESS_KEY_ID": keys["AccessKeyId"], "AWS_SECRET_ACCESS_KEY": keys["SecretAccessKey"],
           "CDK_DEFAULT_ACCOUNT": aws("sts", "get-caller-identity")["Account"]}
    if keys.get("SessionToken"):
        env["AWS_SESSION_TOKEN"] = keys["SessionToken"]
    return env


def outputs(name: str = STACK) -> dict:
    stack = aws("cloudformation", "describe-stacks", "--stack-name", name)["Stacks"][0]
    return {o["OutputKey"]: o["OutputValue"] for o in stack.get("Outputs", [])}


def current_ip() -> str | None:
    for ip in aws("lightsail", "get-static-ips")["staticIps"]:
        if ip["name"] == f"{PREFIX}-ip":
            return ip["ipAddress"]
    return None


def host_for(ip: str) -> str:
    # sslip.io resolves this name to the address, which lets Caddy obtain a free certificate
    return f"{ip.replace('.', '-')}.sslip.io"


def ensure_key_pair():
    HOME.mkdir(exist_ok=True)
    if not KEY.exists():
        run("ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "civic-aegis-deploy", "-f", KEY)
    names = [k["name"] for k in aws("lightsail", "get-key-pairs")["keyPairs"]]
    if f"{PREFIX}-deploy" not in names:
        aws("lightsail", "import-key-pair", "--key-pair-name", f"{PREFIX}-deploy",
            "--public-key-base64", KEY.with_suffix(".pub").read_text().strip())


def cdk_deploy(name: str):
    tool = INFRA / "node_modules" / ".bin" / ("cdk.cmd" if os.name == "nt" else "cdk")
    python = Path(".venv") / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    subprocess.run([str(tool), "deploy", name, "--require-approval", "never", "--exclusively",
                    "--app", f"{python} app.py"], cwd=INFRA, env=aws_environment(), check=True)


def accounts_settings() -> dict:
    out = outputs(ACCOUNTS_STACK)
    return {"COGNITO_USER_POOL_ID": out["UserPoolId"], "COGNITO_CLIENT_ID": out["UserPoolClientId"]}


def deploy_accounts():
    cdk_deploy(ACCOUNTS_STACK)
    print("\nPut these in backend/.env and restart the backend:\n")
    print("".join(f"{key}={value}\n" for key, value in accounts_settings().items()))


def certificate(name: str, policy: str) -> Path:
    """An IoT Core device certificate, created once and reused."""
    folder = HOME / "iot" / name
    if not (folder / f"{name}.private.key").exists():
        folder.mkdir(parents=True, exist_ok=True)
        made = aws("iot", "create-keys-and-certificate", "--set-as-active")
        (folder / f"{name}.cert.pem").write_text(made["certificatePem"])
        (folder / "arn").write_text(made["certificateArn"])
        (folder / f"{name}.private.key").write_text(made["keyPair"]["PrivateKey"])
    aws("iot", "attach-policy", "--policy-name", policy, "--target", (folder / "arn").read_text())
    return folder


def gateway_package(endpoint: str) -> Path:
    """Everything the person with the hardware needs, in one zip."""
    certs = certificate("gateway", f"{PREFIX}-gateway")
    config = {"endpoint": endpoint, "client_id": f"{PREFIX}-gateway-1"}
    target = HOME / "civic-aegis-gateway.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as bundle:
        for source in sorted((ROOT / "gateway").iterdir()):
            if source.is_file():
                bundle.write(source, source.name)
        bundle.writestr("config.json", json.dumps(config, indent=2))
        for name in ("gateway.cert.pem", "gateway.private.key"):
            bundle.write(certs / name, name)
    return target


def ssh_options() -> list[str]:
    return ["-i", str(KEY), "-o", "StrictHostKeyChecking=accept-new", "-o", f"UserKnownHostsFile={HOME / 'known_hosts'}",
            "-o", "ConnectTimeout=10", "-o", "BatchMode=yes"]


def remote(ip: str, script: str):
    subprocess.run(["ssh", *ssh_options(), f"ubuntu@{ip}", "bash -euo pipefail -s"],
                   input=script.encode(), check=True)


def wait_for_server(ip: str):
    for _ in range(60):
        try:
            remote(ip, "cloud-init status --wait >/dev/null; docker --version")
            return
        except subprocess.CalledProcessError:
            time.sleep(10)
    raise SystemExit("The server did not become reachable over SSH.")


def archive(server_certs: Path) -> Path:
    skip = {"__pycache__", ".venv", ".env", "data", "tests", "lambdas", ".pytest_cache", ".coverage", ".ruff_cache"}

    def keep(info: tarfile.TarInfo):
        return None if skip & set(Path(info.name).parts) else info

    target = HOME / "release.tar.gz"
    with tarfile.open(target, "w:gz") as tar:
        for name in ("docker-compose.lightsail.yml", "Caddyfile", "frontend/dist"):
            tar.add(ROOT / name, name)
        tar.add(ROOT / "backend", "backend", filter=keep)
        for name in ("server.cert.pem", "server.private.key"):
            tar.add(server_certs / name, f"certs/{name}")
    return target


def settings_file(out: dict, host: str, endpoint: str) -> str:
    values = {
        "DOMAIN_NAME": host, "CORS_ORIGINS": f"https://{host}",
        "AUTH_MODE": "cognito", **accounts_settings(),
        "AWS_REGION": REGION, "STREAM_SOURCE": "mqtt", "SAVE_AI_MARKDOWN": "false",
        "MQTT_BROKER_HOST": endpoint, "MQTT_BROKER_PORT": "8883", "MQTT_CLIENT_ID": f"{PREFIX}-server",
        "DB_USER": "aegis", "DB_NAME": "aegis", "TELEMETRY_RETENTION_DAYS": "30",
    }
    return "".join(f"{key}={value}\n" for key, value in values.items())


def release(ip: str, package: Path, env: str):
    subprocess.run(["scp", *ssh_options(), str(package), f"ubuntu@{ip}:/tmp/release.tar.gz"], check=True)
    remote(ip, f"""
cd {REMOTE}
rm -rf backend frontend certs
tar -xzf /tmp/release.tar.gz && rm /tmp/release.tar.gz
sudo chown -R 10001 certs && sudo chmod 400 certs/server.private.key
# Passwords and keys are made on the server once and never leave it
if [ ! -f secrets.env ]; then
  (umask 077; printf 'DB_PASSWORD=%s\\nAUTH_SECRET=%s\\nLOCAL_DATA_KEY=%s\\n' \\
    "$(openssl rand -hex 24)" "$(openssl rand -hex 32)" "$(openssl rand -base64 32)" > secrets.env)
fi
(umask 077; cat secrets.env - > .env <<'SETTINGS'
{env}SETTINGS
)
sudo docker compose -f docker-compose.lightsail.yml up -d --build --remove-orphans
sudo docker compose -f docker-compose.lightsail.yml restart caddy
sudo docker image prune -f >/dev/null
""")


def wait_for_site(host: str):
    for _ in range(36):
        try:
            with urllib.request.urlopen(f"https://{host}/api/health", timeout=10) as response:
                print(response.read().decode())
                return
        except OSError:
            time.sleep(5)
    raise SystemExit(f"https://{host}/api/health did not answer. Check `docker compose logs` on the server.")


def delete_legacy(ip: str):
    """Removes the first server and its snapshot, but only once the static IP is on the new one."""
    attached = next((i["attachedTo"] for i in aws("lightsail", "get-static-ips")["staticIps"]
                     if i["name"] == f"{PREFIX}-ip"), None)
    if attached != f"{PREFIX}-web":
        raise SystemExit(f"Static IP {ip} is attached to {attached}, not {PREFIX}-web; legacy server kept.")
    names = {i["name"] for i in aws("lightsail", "get-instances")["instances"]}
    if LEGACY_INSTANCE in names:
        aws("lightsail", "delete-instance", "--instance-name", LEGACY_INSTANCE)
    snapshots = {s["name"] for s in aws("lightsail", "get-instance-snapshots")["instanceSnapshots"]}
    if LEGACY_SNAPSHOT in snapshots:
        aws("lightsail", "delete-instance-snapshot", "--instance-snapshot-name", LEGACY_SNAPSHOT)
    print(f"Deleted {LEGACY_INSTANCE} and {LEGACY_SNAPSHOT} where they existed.")


def deploy(remove_legacy: bool = False):
    ensure_key_pair()
    cdk_deploy(ACCOUNTS_STACK)
    cdk_deploy(STACK)
    ip = current_ip()
    if not ip:
        raise SystemExit("The stack did not create a static IP.")
    host = host_for(ip)
    endpoint = aws("iot", "describe-endpoint", "--endpoint-type", "iot:Data-ATS")["endpointAddress"]

    subprocess.run([shutil.which("npm") or "npm", "run", "build"], cwd=ROOT / "frontend", check=True,
                   env={**os.environ, "VITE_API_URL": f"https://{host}"})
    server_certs = certificate("server", f"{PREFIX}-server")
    wait_for_server(ip)
    package = archive(server_certs)
    release(ip, package, settings_file(outputs(), host, endpoint))
    package.unlink()
    wait_for_site(host)
    print(f"\nDashboard: https://{host}\nHardware package: {gateway_package(endpoint)}")
    if remove_legacy:
        delete_legacy(ip)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--accounts", action="store_true")
    parser.add_argument("--delete-legacy", action="store_true",
                        help="after a good deploy, delete the old aegis-node server and its snapshot")
    args = parser.parse_args()
    deploy_accounts() if args.accounts else deploy(args.delete_legacy)
