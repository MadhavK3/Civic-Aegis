"""Draw the CIVIC-AEGIS AWS UML diagrams as standalone SVG files (no external renderer)."""
import sys
from pathlib import Path
from xml.sax.saxutils import escape

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)

INK, MUTED, LINE, FILL, SOFT, BLUE, BLUE_SOFT = "#0f172a", "#475569", "#64748b", "#ffffff", "#f8fafc", "#2563eb", "#eff6ff"
FONT = "Segoe UI, Inter, Roboto, Arial, sans-serif"
CW = 6.3  # approx px per char at 12px


def tw(s, size=12):
    return len(s) * CW * size / 12


class Svg:
    def __init__(self, w, h, title):
        self.w, self.h, self.parts = w, h, []
        self.text(w / 2, 26, title, size=17, weight="600", anchor="middle")

    def add(self, s):
        self.parts.append(s)

    def rect(self, x, y, w, h, fill=FILL, stroke=LINE, rx=0, dash=None, sw=1.2):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{d}/>')

    def text(self, x, y, s, size=12, weight="400", anchor="start", color=INK, italic=False, bg=False):
        if bg:
            wdt = tw(s, size) + 8
            x0 = x - wdt / 2 if anchor == "middle" else (x - wdt if anchor == "end" else x - 4)
            self.add(f'<rect x="{x0:.1f}" y="{y - size}" width="{wdt:.1f}" height="{size + 5}" fill="#ffffff" opacity="0.92"/>')
        st = ' font-style="italic"' if italic else ""
        self.add(f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" font-weight="{weight}" text-anchor="{anchor}" fill="{color}"{st}>{escape(s)}</text>')

    def lines(self, x, y, rows, size=12, anchor="start", gap=None, **kw):
        gap = gap or size + 5
        for i, r in enumerate(rows):
            self.text(x, y + i * gap, r, size=size, anchor=anchor, **kw)

    def path(self, pts, head="filled", dash=None, color=LINE, tail=None, sw=1.3):
        d = " ".join(f"{'M' if i == 0 else 'L'}{x:.1f},{y:.1f}" for i, (x, y) in enumerate(pts))
        m = f' marker-end="url(#{head})"' if head else ""
        t = f' marker-start="url(#{tail}s)"' if tail else ""
        ds = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{sw}"{ds}{m}{t}/>')

    def save(self, name):
        self.parts[0] = ""
        self.text(self.w / 2, 26, name, size=17, weight="600", anchor="middle")
        self.parts[0] = self.parts.pop()
        defs = f"""<defs>
<marker id="filled" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="{LINE}"/></marker>
<marker id="open" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path d="M0,0 L10,5 L0,10" fill="none" stroke="{LINE}" stroke-width="1.4"/></marker>
<marker id="hollow" viewBox="0 0 12 12" refX="12" refY="6" markerWidth="13" markerHeight="13" orient="auto"><path d="M0,0 L12,6 L0,12 z" fill="#fff" stroke="{LINE}" stroke-width="1.2"/></marker>
<marker id="opens" viewBox="0 0 10 10" refX="0" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path d="M10,0 L0,5 L10,10" fill="none" stroke="{LINE}" stroke-width="1.4"/></marker>
</defs>"""
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" viewBox="0 0 {self.w} {self.h}" font-family="{FONT}">'
               f'{defs}<rect width="100%" height="100%" fill="#ffffff"/>' + "".join(self.parts) + "</svg>")
        (OUT / f"{name}.svg").write_text(svg, encoding="utf-8")


# ---------- shared UML shapes ----------

def node3d(s, x, y, w, h, stereo, name, fill=FILL, depth=10):
    """UML deployment node (cube)."""
    s.add(f'<path d="M{x},{y} L{x + depth},{y - depth} L{x + w + depth},{y - depth} L{x + w + depth},{y + h - depth} L{x + w},{y + h} Z" fill="#e2e8f0" stroke="{LINE}" stroke-width="1.2"/>')
    s.rect(x, y, w, h, fill=fill)
    s.add(f'<path d="M{x + w},{y} L{x + w + depth},{y - depth}" stroke="{LINE}" stroke-width="1.2"/>')
    s.text(x + w / 2, y + 17, f"«{stereo}»", size=11, anchor="middle", color=MUTED)
    s.text(x + w / 2, y + 33, name, size=13, weight="600", anchor="middle")


def artifact(s, x, y, w, h, name, stereo="artifact", sub=None):
    s.rect(x, y, w, h, fill=BLUE_SOFT, stroke=BLUE)
    ix, iy = x + w - 20, y + 7  # document icon
    s.add(f'<path d="M{ix},{iy} h8 l5,5 v12 h-13 z M{ix + 8},{iy} v5 h5" fill="#fff" stroke="{BLUE}" stroke-width="1"/>')
    s.text(x + 10, y + 17, f"«{stereo}»", size=10.5, color=MUTED)
    s.text(x + 10, y + 34, name, size=12.5, weight="600")
    if sub:
        s.lines(x + 10, y + 51, sub if isinstance(sub, list) else [sub], size=11, color=MUTED, gap=15)


def component(s, x, y, w, h, name, stereo="component", fill=FILL):
    s.rect(x, y, w, h, fill=fill)
    ix, iy = x + w - 26, y + 8
    s.rect(ix + 4, iy, 16, 20, fill="#fff")
    s.rect(ix, iy + 4, 8, 4, fill="#fff")
    s.rect(ix, iy + 12, 8, 4, fill="#fff")
    s.text(x + 10, y + 18, f"«{stereo}»", size=10.5, color=MUTED)
    s.text(x + 10, y + 35, name, size=13, weight="600")


def actor(s, x, y, name):
    s.add(f'<circle cx="{x}" cy="{y - 35}" r="11" fill="#fff" stroke="{INK}" stroke-width="1.4"/>')
    s.add(f'<path d="M{x},{y - 24} V{y + 4} M{x - 17},{y - 13} H{x + 17} M{x},{y + 4} L{x - 13},{y + 28} M{x},{y + 4} L{x + 13},{y + 28}" stroke="{INK}" stroke-width="1.4" fill="none"/>')
    for i, part in enumerate(name.split("\n")):
        s.text(x, y + 46 + i * 15, part, size=12, weight="600", anchor="middle")


def label(s, x, y, txt, anchor="middle", size=11):
    s.text(x, y, txt, size=size, anchor=anchor, color=MUTED, bg=True)


# =====================================================================
# 1. Deployment diagram
# =====================================================================
def deployment():
    s = Svg(1640, 1020, "CIVIC-AEGIS on AWS: UML deployment diagram")
    # field site
    s.rect(20, 60, 320, 570, fill=SOFT, dash="6 4", rx=6)
    s.text(32, 80, "Field site (any number of mesh networks)", size=12, weight="600", color=MUTED)
    node3d(s, 40, 105, 270, 75, "device", "ESP32 relay node [1..*]")
    s.text(175, 168, "sensor firmware (read-only .ino)", size=11, anchor="middle", color=MUTED)
    node3d(s, 40, 235, 270, 75, "device", "Gateway: MQTT")
    s.text(175, 298, "painlessMesh root, TLS client cert", size=11, anchor="middle", color=MUTED)
    node3d(s, 40, 365, 270, 75, "device", "Gateway: USB serial")
    s.text(175, 428, "painlessMesh root, 115200 baud", size=11, anchor="middle", color=MUTED)
    node3d(s, 40, 490, 270, 125, "executionEnvironment", "Edge bridge PC")
    artifact(s, 55, 535, 240, 66, "serial-forwarder", "Greengrass v2 component", "reconnect loop, X.509 cert")
    s.path([(175, 180), (175, 235)], head="open", dash="5 4")
    label(s, 175, 212, "painlessMesh RF (2.4 GHz)")
    s.path([(175, 440), (175, 490)])
    label(s, 175, 469, "USB serial")

    # operators
    s.rect(20, 660, 320, 330, fill=SOFT, dash="6 4", rx=6)
    s.text(32, 680, "Operators and call recipients", size=12, weight="600", color=MUTED)
    node3d(s, 40, 705, 270, 105, "device", "Operator laptop / phone")
    artifact(s, 55, 745, 115, 50, "VPN client", "client")
    artifact(s, 180, 745, 115, 50, "React SPA", "artifact")
    node3d(s, 40, 825, 270, 75, "device", "Phones [1..*]")
    s.text(175, 888, "users + extra call contacts", size=11, anchor="middle", color=MUTED)

    # region
    s.rect(380, 40, 1240, 960, fill="#fbfdff", stroke=BLUE, rx=8, sw=1.6)
    s.text(395, 62, "«cloud»  AWS account civic-aegis-prod, one Region", size=13, weight="600", color=BLUE)
    managed = [(410, "IoT Core", ["X.509 per gateway", "rule: tag stream, route"]),
               (650, "Kinesis Data Streams", ["on-demand, KMS", "partition key = node uid"]),
               (890, "Cognito user pool", ["MFA required, no sign-up", "groups: admin/operator/viewer"]),
               (1130, "Amazon Bedrock", ["Claude, Converse API", "Guardrail enforced by IAM"]),
               (1370, "S3 (private)", ["web bundle, archive,", "audit logs (Object Lock)"])]
    for x, n, sub in managed:
        node3d(s, x, 95, 220, 85, "service", n)
        s.lines(x + 110, 147, sub, size=11, anchor="middle", color=MUTED, gap=14)

    # VPC
    s.rect(400, 225, 1200, 590, fill="#ffffff", stroke=LINE, rx=6, dash="8 4")
    s.text(760, 245, "«VPC»  10.20.0.0/16 · 3 AZs · no public IPs", size=12, weight="600", color=MUTED)
    node3d(s, 430, 275, 300, 325, "executionEnvironment", "AWS Lambda (in VPC)")
    artifact(s, 445, 320, 270, 82, "ingest-worker", "artifact", ["normalise, Kalman, EWMA/CUSUM,", "IsolationForest, fusion, hazards"])
    artifact(s, 445, 412, 270, 82, "call-dispatcher", "artifact", ["rounds every 2 min until ack", "decrypts numbers (KMS)"])
    artifact(s, 445, 504, 270, 82, "auth-challenge triggers", "artifact", ["Define / Create / Verify", "WebAuthn (py_webauthn)"])
    node3d(s, 790, 275, 330, 325, "executionEnvironment", "ECS Fargate (autoscaled)")
    artifact(s, 805, 320, 300, 82, "api (FastAPI)", "artifact", ["REST + WebSocket fan-out", "role guards, audit log"])
    artifact(s, 805, 412, 300, 82, "ai-gateway", "artifact", ["placeholder vault (per request)", "tool runner, Bedrock client"])
    artifact(s, 805, 504, 300, 82, "forecast-retrain", "scheduled task", ["XGBoost water-level model", "EventBridge Scheduler"])
    node3d(s, 1180, 275, 390, 95, "endpoint", "VPC interface endpoints")
    s.lines(1375, 327, ["bedrock-runtime, kinesis, sqs, sms-voice,", "secretsmanager, kms, ecr, logs, s3 (gateway)"], size=11, anchor="middle", color=MUTED, gap=14)
    node3d(s, 1180, 405, 390, 195, "subnet", "Isolated data subnets")
    artifact(s, 1195, 450, 360, 66, "Aurora PostgreSQL Serverless v2", "database", "Multi-AZ, KMS, via RDS Proxy + IAM auth")
    artifact(s, 1195, 524, 360, 66, "ElastiCache Valkey", "cache", "filter state per {stream, uid}, pub/sub, TLS")
    node3d(s, 470, 665, 230, 80, "endpoint", "Client VPN endpoint")
    s.text(585, 730, "mutual TLS + SAML SSO", size=11, anchor="middle", color=MUTED)
    node3d(s, 790, 665, 330, 80, "loadBalancer", "Internal ALB + AWS WAF")
    s.text(955, 730, "HTTPS 443, Cognito auth action", size=11, anchor="middle", color=MUTED)
    node3d(s, 1180, 665, 390, 80, "dns", "Route 53 private hosted zone")
    s.text(1375, 730, "aegis.internal → internal ALB", size=11, anchor="middle", color=MUTED)
    s.text(1000, 795, "Security groups: ALB ← VPN only · tasks ← ALB only · data ← tasks/Lambdas only · NAT egress via Network Firewall allow-list", size=11, anchor="middle", color=MUTED)

    # bottom managed row
    node3d(s, 410, 860, 200, 80, "service", "SQS FIFO")
    s.text(510, 927, "critical-alerts, dedup = alert id", size=10.5, anchor="middle", color=MUTED)
    node3d(s, 650, 860, 240, 80, "service", "End User Messaging")
    s.text(770, 927, "SMS & Voice v2, SendVoiceMessage", size=10.5, anchor="middle", color=MUTED)
    node3d(s, 930, 860, 650, 80, "service", "Security and audit")
    s.text(1255, 927, "CloudTrail · GuardDuty · Security Hub · Config · Macie · Inspector · Flow Logs · AWS Backup", size=11, anchor="middle", color=MUTED)

    # communication paths
    s.path([(310, 272), (360, 272), (360, 140), (410, 140)])
    label(s, 360, 206, "MQTT 8883 mTLS", size=10.5)
    s.path([(310, 553), (370, 553), (370, 160), (410, 160)])
    label(s, 370, 520, "MQTT 8883 mTLS", size=10.5)
    s.path([(630, 137), (650, 137)])
    s.path([(690, 180), (690, 320)])
    label(s, 690, 262, "ordered batches")
    s.path([(580, 600), (580, 625), (1375, 625), (1375, 600)], head=None)
    label(s, 990, 629, "SQL (IAM token) · state · PUBLISH")
    s.path([(1120, 430), (1180, 430)], head="open", tail="open")
    s.path([(1120, 320), (1180, 320)])
    s.path([(1240, 275), (1240, 180)])
    s.path([(1480, 275), (1480, 180)])
    s.path([(955, 665), (955, 600)])
    label(s, 955, 650, "HTTPS")
    s.path([(700, 705), (790, 705)])
    s.path([(310, 760), (400, 760), (400, 705), (470, 705)])
    label(s, 400, 742, "TLS, split tunnel", size=10.5)
    s.path([(1120, 705), (1180, 705)], head=None, dash="4 3")
    s.path([(1120, 685), (1160, 685), (1160, 205), (1000, 205), (1000, 180)], dash="6 4", head="open")
    label(s, 1160, 650, "OIDC", size=10.5)
    s.path([(445, 600), (445, 860)])
    label(s, 445, 840, "SendMessage / poll", size=10.5)
    s.path([(715, 600), (715, 655), (760, 655), (760, 860)])
    label(s, 760, 840, "SendVoiceMessage", size=10.5)
    s.path([(770, 940), (770, 970), (175, 970), (175, 900)])
    label(s, 470, 974, "PSTN voice call")
    s.path([(760, 95), (760, 70), (1480, 70), (1480, 95)], dash="6 4", head="open")
    label(s, 1120, 74, "Firehose → raw archive")
    s.save("01-deployment")


# =====================================================================
# 2. Use case diagram
# =====================================================================
def use_cases():
    s = Svg(1340, 1000, "CIVIC-AEGIS on AWS: UML use case diagram")
    s.rect(240, 50, 830, 930, fill=SOFT, rx=6)
    s.text(258, 72, "CIVIC-AEGIS (private, AWS)", size=13, weight="600", color=MUTED)

    def uc(cx, cy, t, rx=140):
        s.add(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="28" fill="#fff" stroke="{BLUE}" stroke-width="1.3"/>')
        rows = t.split("\n")
        for i, r in enumerate(rows):
            s.text(cx, cy + 4 + (i - (len(rows) - 1) / 2) * 15, r, size=12, anchor="middle")
        return cx, cy

    L = 430
    sign = uc(L, 110, "Sign in\n(password + 2nd factor)")
    dash = uc(L, 190, "View live dashboard")
    hist = uc(L, 270, "View history and reports")
    ask = uc(L, 375, "Ask the assistant")
    ack = uc(L, 455, "Acknowledge alert")
    asg = uc(L, 535, "Assign / resolve alert")
    usr = uc(L, 650, "Manage users and roles")
    cl = uc(L, 730, "Manage call list")
    stream = uc(L, 810, "Select active stream")
    gw = uc(L, 890, "Manage gateways")
    R = 870
    mfa = uc(R, 110, "Verify 2nd factor\n(TOTP · OTP · biometric)", rx=150)
    red = uc(R, 240, "Query Bedrock with\nplaceholders only", rx=150)
    tel = uc(R, 380, "Send telemetry")
    crit = uc(R, 500, "Raise critical alert")
    call = uc(R, 620, "Place alert calls")
    ver = uc(R, 730, "Verify phone number")
    cert = uc(R, 890, "Issue / revoke\ndevice certificate", rx=150)

    def rel(a, b, kind, lx, ly):
        s.path([(a[0] + 140, a[1]), (b[0] - 150, b[1])], head="open", dash="6 4")
        label(s, lx, ly, f"«{kind}»")

    rel(sign, mfa, "include", 650, 104)
    rel(ask, red, "include", 650, 300)
    rel(cl, ver, "include", 650, 724)
    rel(gw, cert, "include", 650, 884)
    s.path([(R, 472), (R, 408)], head="open", dash="6 4")
    label(s, R + 48, 444, "«extend»")
    s.text(R + 95, 444, "[hazard critical]", size=10.5, color=MUTED)
    s.path([(R, 528), (R, 592)], head="open", dash="6 4")
    label(s, R + 50, 564, "«include»")

    actor(s, 110, 200, "Viewer")
    actor(s, 110, 470, "Operator")
    actor(s, 110, 800, "Admin")
    s.path([(110, 425), (110, 260)], head="hollow")
    s.path([(110, 755), (110, 545)], head="hollow")
    for cy in (110, 190, 270):
        s.path([(128, 190), (L - 140, cy)], head=None)
    for cy in (375, 455, 535):
        s.path([(128, 460), (L - 140, cy)], head=None)
    for cy in (650, 730, 810, 890):
        s.path([(128, 790), (L - 140, cy)], head=None)

    actor(s, 1200, 250, "Amazon Bedrock\n«system»")
    actor(s, 1200, 390, "Gateway device")
    actor(s, 1200, 630, "Phone recipient")
    actor(s, 1200, 120, "Cognito\n«system»")
    s.path([(R + 150, 110), (1180, 100)], head=None)
    s.path([(R + 150, 240), (1180, 235)], head=None)
    s.path([(R + 140, 380), (1180, 375)], head=None)
    s.path([(R + 140, 620), (1180, 615)], head=None)
    s.path([(R + 140, 730), (1150, 730), (1150, 640), (1180, 625)], head=None)
    s.save("02-use-cases")


# =====================================================================
# 3. Class diagram
# =====================================================================
def classbox(s, x, y, w, name, attrs, ops=(), stereo=None):
    head = 44 if stereo else 30
    h = head + 10 + len(attrs) * 17 + (10 + len(ops) * 17 if ops else 6)
    s.rect(x, y, w, h)
    s.rect(x, y, w, head, fill=BLUE_SOFT, stroke=LINE)
    if stereo:
        s.text(x + w / 2, y + 16, f"«{stereo}»", size=10.5, anchor="middle", color=MUTED)
    s.text(x + w / 2, y + head - 10, name, size=13, weight="600", anchor="middle")
    yy = y + head + 17
    for a in attrs:
        s.text(x + 10, yy, a, size=11.5)
        yy += 17
    if ops:
        sep = y + head + 10 + len(attrs) * 17
        s.add(f'<path d="M{x},{sep} H{x + w}" stroke="{LINE}"/>')
        yy = sep + 18
        for o in ops:
            s.text(x + 10, yy, o, size=11.5)
            yy += 17
    return h


def classes():
    s = Svg(1370, 890, "CIVIC-AEGIS on AWS: UML class diagram (new and changed data)")
    W = 300
    X = [30, 370, 710, 1040]
    classbox(s, X[0], 60, W, "AppUser", ["- id: UUID", "- cognitoSub: String", "- displayName: String", "- role: Role",
                                         "- phoneE164: Encrypted<String>", "- callEnabled: Boolean", "- createdAt: Timestamp"],
             ["+ hasRole(r: Role): Boolean", "+ canBeCalled(): Boolean"])
    classbox(s, X[1], 60, W, "CallContact", ["- id: UUID", "- label: String", "- phoneE164: Encrypted<String>",
                                             "- networkIds: String[*]", "- verified: Boolean", "- enabled: Boolean"],
             ["+ sendVerificationCode()", "+ confirm(code: String): Boolean"])
    classbox(s, X[2], 60, W, "AuditLog", ["- id: Long", "- action: String", "- before: JSON", "- after: JSON", "- at: Timestamp"])
    classbox(s, X[3], 60, W - 10, "Node", ["- uid: UUID {readOnly}", "- number: Integer", "- name: String", "- networkId: String", "- stream: String"])
    classbox(s, X[0], 450, W, "WebAuthnCredential", ["- credentialId: Bytes", "- publicKey: Bytes", "- signCount: Integer", "- transports: String[*]"],
             ["+ verify(assertion): Boolean"])
    classbox(s, X[1], 450, W, "CallAttempt", ["- id: UUID", "- targetKind: TargetKind", "- round: Integer", "- messageId: String",
                                              "- status: CallStatus", "- at: Timestamp"])
    classbox(s, X[2], 450, W, "Alert", ["- id: Long", "- stream: String", "- hazard: String", "- severity: String",
                                        "- status: AlertStatus", "- openedAt: Timestamp"],
             ["+ acknowledge(by: AppUser)", "+ assign(to: AppUser)", "+ resolve()"])
    classbox(s, X[0], 700, 240, "Role", ["ADMIN", "OPERATOR", "VIEWER"], stereo="enumeration")
    classbox(s, X[1], 700, 240, "CallStatus", ["QUEUED · RINGING · ANSWERED", "NO_ANSWER · FAILED"], stereo="enumeration")
    classbox(s, X[2], 700, 300, "AlertStatus", ["OPEN · CALLING · ESCALATED", "ACKNOWLEDGED · ASSIGNED", "TRACKING · RESOLVED"], stereo="enumeration")
    classbox(s, X[3], 700, 240, "TargetKind", ["USER", "CONTACT"], stereo="enumeration")

    def mult(x, y, t, anchor="start"):
        s.text(x, y, t, size=11.5, anchor=anchor, color=BLUE, weight="600")

    # AppUser 1 -- * WebAuthnCredential (composition)
    s.add(f'<path d="M180,263 l-6,10 l6,10 l6,-10 z" fill="{INK}"/>')
    s.path([(180, 283), (180, 450)], head=None)
    mult(188, 299, "1"); mult(188, 442, "0..*")
    label(s, 180, 380, "owns")
    # AppUser 1 -- * CallContact
    s.path([(330, 150), (370, 150)], head="open")
    mult(334, 143, "1"); mult(366, 143, "0..*", "end")
    label(s, 350, 170, "adds", size=10)
    # AppUser 1 -- * AuditLog (over the top)
    s.path([(180, 60), (180, 46), (860, 46), (860, 60)], head="open")
    mult(188, 58, "1"); mult(868, 58, "0..*")
    label(s, 520, 50, "performs")
    # Alert * -- 1 Node
    s.path([(1010, 500), (1190, 500), (1190, 191)], head="open")
    mult(1016, 493, "0..*"); mult(1198, 207, "1")
    label(s, 1100, 504, "raised on")
    # Alert 1 -- * CallAttempt (composition)
    s.add(f'<path d="M710,520 l-10,-6 l-10,6 l10,6 z" fill="{INK}"/>')
    s.path([(690, 520), (670, 520)], head=None)
    mult(706, 512, "1", "end"); mult(674, 540, "0..*")
    # CallAttempt * -- 0..1 CallContact
    s.path([(520, 450), (520, 246)], head="open")
    mult(528, 440, "0..*"); mult(528, 262, "0..1")
    label(s, 520, 340, "calls")
    # CallAttempt * -- 0..1 AppUser
    s.path([(370, 560), (350, 560), (350, 240), (330, 240)], head="open")
    mult(366, 578, "0..*", "end"); mult(334, 232, "0..1")
    label(s, 350, 330, "calls", size=10)
    # Alert * -- 0..1 AppUser (acknowledgedBy)
    s.path([(860, 450), (860, 420), (260, 420), (260, 263)], head="open")
    mult(268, 281, "0..1")
    label(s, 650, 424, "acknowledgedBy / assignee", size=10.5)
    mult(868, 444, "0..*")
    s.add(f'<path d="M345,420 L345,420" />')
    s.text(30, 875, "Encrypted<String>: pgcrypto column encrypted with a KMS data key (envelope encryption). Only call-dispatcher and admin routes can decrypt.", size=11, color=MUTED)
    s.save("03-class-model")


# =====================================================================
# 4. State machine
# =====================================================================
def state(s, x, y, w, h, name, rows=()):
    s.rect(x, y, w, h, rx=14, fill="#fff", stroke=BLUE, sw=1.4)
    s.text(x + w / 2, y + 22, name, size=13, weight="600", anchor="middle")
    if rows:
        s.add(f'<path d="M{x},{y + 32} H{x + w}" stroke="{BLUE}" stroke-width="1"/>')
        s.lines(x + 12, y + 50, rows, size=11, color=MUTED, gap=15)


def state_machine():
    s = Svg(1300, 560, "CIVIC-AEGIS on AWS: UML state machine for a critical alert")
    s.add(f'<circle cx="55" cy="160" r="9" fill="{INK}"/>')
    state(s, 130, 125, 190, 70, "Open", ["entry / insert alert, siren on"])
    state(s, 430, 95, 290, 130, "Calling", ["entry / load users + call list", "do / SendVoiceMessage to all",
                                             "entry / write CallAttempt rows", "n: round counter"])
    state(s, 900, 120, 250, 80, "Escalated", ["entry / call admins again + SMS"])
    state(s, 120, 340, 230, 70, "Acknowledged", ["entry / stop calls, log actor"])
    state(s, 440, 340, 200, 70, "Assigned", ["entry / notify assignee"])
    state(s, 730, 340, 190, 70, "Tracking")
    state(s, 1010, 340, 190, 70, "Resolved", ["entry / siren off, audit"])
    s.add(f'<circle cx="1255" cy="375" r="11" fill="#fff" stroke="{INK}" stroke-width="1.4"/><circle cx="1255" cy="375" r="6" fill="{INK}"/>')

    s.path([(64, 160), (130, 160)])
    s.text(28, 190, "critical hazard", size=10.5, color=MUTED)
    s.text(28, 206, "[V > 5 V or tilt]", size=10.5, color=MUTED)
    s.path([(320, 160), (430, 160)])
    label(s, 375, 152, "/ enqueue SQS", size=10.5)
    s.path([(640, 95), (640, 65), (690, 65), (690, 95)])
    label(s, 665, 58, "after(2 min) [no ack and n < max] / n++", size=10.5)
    s.path([(720, 160), (900, 160)])
    label(s, 810, 152, "[n = max and no ack]", size=10.5)
    s.path([(470, 225), (470, 300), (200, 300), (200, 340)])
    label(s, 335, 294, "ack(user)", size=10.5)
    s.path([(1025, 200), (1025, 270), (280, 270), (280, 340)])
    label(s, 700, 264, "ack(user)", size=10.5)
    s.path([(350, 375), (440, 375)])
    label(s, 395, 367, "assign(user)", size=10.5)
    s.path([(640, 375), (730, 375)])
    label(s, 685, 367, "start work", size=10.5)
    s.path([(920, 375), (1010, 375)])
    label(s, 965, 367, "resolve()", size=10.5)
    label(s, 965, 400, "[hazard cleared]", size=10.5)
    s.path([(1200, 375), (1244, 375)])

    # note
    s.add(f'<path d="M640,460 H1100 V500 L1088,512 H640 Z M1088,512 V500 H1100" fill="#fffbeb" stroke="#b45309" stroke-width="1"/>')
    s.lines(652, 480, ["A silent pole never clears a critical alert (AGENTS.md rule 11).",
                       "Only a person can resolve it; telemetry can only re-open it."], size=11, color="#78350f", gap=15)
    s.path([(1060, 460), (1100, 410)], head=None, dash="4 3", color="#b45309")
    s.save("04-alert-state-machine")


# =====================================================================
# 5-8. Sequence diagrams
# =====================================================================
def sequence(name, title, parts, steps, gap=180, notes=()):
    """parts: list of (label, kind) kind in {'actor','box'}; steps: tuples."""
    n = len(parts)
    W = 70 + n * gap + 150
    # first pass to compute height
    y = 130
    for st in steps:
        y += {"frag": 30, "else": 30, "end": 18, "self": 46}.get(st[0], 38)
    H = y + 90
    s = Svg(W, H, title)
    xs = [70 + gap / 2 + i * gap - 30 for i in range(n)]
    for (lbl, kind), x in zip(parts, xs):
        if kind == "actor":
            actor(s, x, 92, lbl)
        else:
            rows = lbl.split("\n")
            s.rect(x - 78, 48, 156, 52, rx=3, fill=BLUE_SOFT, stroke=BLUE)
            for i, r in enumerate(rows):
                s.text(x, 70 + i * 15 - (len(rows) - 1) * 6, r, size=12, weight="600", anchor="middle")
        s.path([(x, 150 if kind == "actor" else 100), (x, H - 30)], head=None, dash="5 4", color="#94a3b8", sw=1)
    idx = {lbl.split("\n")[0]: i for i, (lbl, _) in enumerate(parts)}
    y = 150
    stack = []
    num = 0
    for st in steps:
        k = st[0]
        if k == "msg" or k == "ret":
            _, a, b, txt = st
            num += 1
            xa, xb = xs[idx[a]], xs[idx[b]]
            y += 38
            sgn = 1 if xb > xa else -1
            s.path([(xa, y), (xb - sgn * 1, y)], head="filled" if k == "msg" else "open", dash="6 4" if k == "ret" else None, color=INK if k == "msg" else LINE)
            s.text((xa + xb) / 2, y - 7, f"{num}. {txt}", size=11.5, anchor="middle", bg=True)
        elif k == "self":
            _, a, txt = st
            num += 1
            xa = xs[idx[a]]
            y += 20
            s.path([(xa, y), (xa + 36, y), (xa + 36, y + 20), (xa + 2, y + 20)], color=INK)
            s.text(xa + 44, y + 14, f"{num}. {txt}", size=11.5, bg=True)
            y += 26
        elif k == "frag":
            _, kind, guard, a, b = st
            y += 30
            stack.append((kind, guard, y, xs[idx[a]] - 95, xs[idx[b]] + 95 + (180 if len(st) > 5 else 0), []))
        elif k == "else":
            y += 30
            stack[-1][5].append((y, st[1]))
        elif k == "end":
            y += 18
            kind, guard, y0, x0, x1, elses = stack.pop()
            depth = len(stack) * 8
            x0 += depth; x1 -= depth
            s.parts.insert(1, f'<rect x="{x0}" y="{y0 - 22}" width="{x1 - x0}" height="{y - y0 + 22}" fill="none" stroke="{MUTED}" stroke-width="1.1"/>')
            s.add(f'<path d="M{x0},{y0 - 22} h{tw(kind) + 22} v12 l-8,8 H{x0}" fill="#f1f5f9" stroke="{MUTED}" stroke-width="1.1"/>')
            s.text(x0 + 8, y0 - 8, kind, size=11.5, weight="700")
            s.text(x0 + tw(kind) + 32, y0 - 8, f"[{guard}]", size=11.5, color=BLUE, weight="600")
            for ye, g in elses:
                s.path([(x0, ye - 22), (x1, ye - 22)], head=None, dash="6 4", color=MUTED)
                s.text(x0 + 10, ye - 8, f"[{g}]", size=11.5, color=BLUE, weight="600")
    for (a, txt, ny) in notes:
        x = xs[idx[a]]
        rows = txt.split("\n")
        w = max(tw(r, 11) for r in rows) + 24
        s.add(f'<path d="M{x - w / 2},{ny} h{w - 10} l10,10 v{len(rows) * 15 + 6} h-{w} z" fill="#fffbeb" stroke="#b45309"/>')
        s.lines(x - w / 2 + 10, ny + 17, rows, size=11, color="#78350f", gap=15)
    s.save(name)


def seq_ingest():
    parts = [("ESP32 node", "box"), ("Gateway /\nedge bridge", "box"), ("IoT Core", "box"), ("Kinesis", "box"),
             ("ingest-worker\n(Lambda)", "box"), ("Valkey", "box"), ("Aurora\n(RDS Proxy)", "box"), ("SQS FIFO", "box"),
             ("api (ECS)", "box"), ("Browser", "actor")]
    steps = [("msg", "ESP32 node", "Gateway /", "painlessMesh JSON"),
             ("msg", "Gateway /", "IoT Core", "MQTT publish (mTLS, QoS 1)"),
             ("msg", "IoT Core", "Kinesis", "rule: key = node uid"),
             ("msg", "Kinesis", "ingest-worker", "ordered batch per shard"),
             ("msg", "ingest-worker", "Valkey", "GET active stream + state"),
             ("ret", "Valkey", "ingest-worker", "stream, filter state"),
             ("frag", "alt", "record.stream ≠ active", "Kinesis", "SQS FIFO"),
             ("self", "ingest-worker", "drop record"),
             ("else", "active stream"),
             ("self", "ingest-worker", "normalise → Kalman → EWMA/CUSUM → IForest → fusion"),
             ("msg", "ingest-worker", "Valkey", "SET filter state"),
             ("msg", "ingest-worker", "Aurora", "executemany (one transaction)"),
             ("msg", "ingest-worker", "Valkey", "PUBLISH packets:{stream}"),
             ("frag", "opt", "new critical hazard", "Kinesis", "Aurora"),
             ("msg", "ingest-worker", "Aurora", "INSERT alert (OPEN)"),
             ("msg", "ingest-worker", "SQS FIFO", "SendMessage (dedup = alert id)"),
             ("end",), ("end",),
             ("ret", "Valkey", "api (ECS)", "packet (subscription)"),
             ("ret", "api (ECS)", "Browser", "WebSocket frame (rAF-throttled)")]
    sequence("05-seq-telemetry-ingest", "Sequence: telemetry ingestion and load balancing", parts, steps, gap=165)


def seq_login():
    parts = [("User", "actor"), ("Client VPN", "box"), ("Internal ALB", "box"), ("Cognito\n(managed login)", "box"),
             ("Auth-challenge\nLambdas", "box"), ("api (FastAPI)", "box")]
    steps = [("msg", "User", "Client VPN", "connect (device cert + SSO)"),
             ("ret", "Client VPN", "User", "tunnel up (split)"),
             ("msg", "User", "Internal ALB", "GET https://aegis.internal"),
             ("ret", "Internal ALB", "User", "302 → Cognito (OIDC + PKCE)"),
             ("msg", "User", "Cognito", "username + password (SRP)"),
             ("ret", "Cognito", "User", "choose second factor"),
             ("frag", "alt", "TOTP app / SMS OTP / email OTP", "User", "Auth-challenge"),
             ("msg", "User", "Cognito", "6-digit code"),
             ("self", "Cognito", "verify code"),
             ("else", "biometric (WebAuthn)"),
             ("msg", "Cognito", "Auth-challenge", "CreateAuthChallenge"),
             ("ret", "Auth-challenge", "Cognito", "WebAuthn options + challenge"),
             ("ret", "Cognito", "User", "challenge"),
             ("self", "User", "fingerprint / face on device"),
             ("msg", "User", "Cognito", "signed assertion"),
             ("msg", "Cognito", "Auth-challenge", "VerifyAuthChallenge"),
             ("ret", "Auth-challenge", "Cognito", "answerCorrect = true"),
             ("end",),
             ("ret", "Cognito", "Internal ALB", "auth code → tokens"),
             ("msg", "Internal ALB", "api (FastAPI)", "request + x-amzn-oidc-data"),
             ("self", "api (FastAPI)", "verify ALB signature, group → role"),
             ("ret", "api (FastAPI)", "User", "dashboard (via ALB)")]
    sequence("06-seq-login-mfa", "Sequence: sign-in with MFA (credential + chosen second factor)", parts, steps, gap=200)


def seq_calls():
    parts = [("ingest-worker", "box"), ("SQS FIFO", "box"), ("call-dispatcher", "box"), ("Aurora", "box"),
             ("End User\nMessaging", "box"), ("Phones", "box"), ("Operator", "actor"), ("api (FastAPI)", "box")]
    steps = [("msg", "ingest-worker", "SQS FIFO", "SendMessage(alert id)"),
             ("msg", "SQS FIFO", "call-dispatcher", "deliver"),
             ("msg", "call-dispatcher", "Aurora", "users with verified phone + enabled contacts"),
             ("ret", "Aurora", "call-dispatcher", "recipients (decrypted via KMS)"),
             ("frag", "loop", "round n ≤ max", "SQS FIFO", "api (FastAPI)"),
             ("msg", "call-dispatcher", "Aurora", "read alert status"),
             ("frag", "break", "status = ACKNOWLEDGED", "SQS FIFO", "Aurora"),
             ("self", "call-dispatcher", "stop calling"),
             ("end",),
             ("msg", "call-dispatcher", "End User", "SendVoiceMessage × recipients"),
             ("msg", "End User", "Phones", "voice call: \"critical alert, Pole 14\""),
             ("ret", "End User", "call-dispatcher", "delivery events (SNS)"),
             ("msg", "call-dispatcher", "Aurora", "INSERT call_attempt rows"),
             ("frag", "opt", "someone acknowledges", "Aurora", "api (FastAPI)"),
             ("msg", "Operator", "api (FastAPI)", "acknowledge alert"),
             ("msg", "api (FastAPI)", "Aurora", "UPDATE alert ACKNOWLEDGED"),
             ("end",),
             ("self", "call-dispatcher", "wait 2 min (SQS delay)"),
             ("end",),
             ("frag", "opt", "n = max and not acknowledged", "SQS FIFO", "Phones"),
             ("msg", "call-dispatcher", "Aurora", "status = ESCALATED"),
             ("msg", "call-dispatcher", "End User", "call admins again + SMS"),
             ("end",)]
    sequence("07-seq-alert-calls", "Sequence: critical alert to phone calls", parts, steps, gap=185)


def seq_bedrock():
    parts = [("Operator", "actor"), ("api (FastAPI)", "box"), ("ai-gateway\n(placeholder vault)", "box"),
             ("Amazon Bedrock\n(Claude + Guardrail)", "box"), ("Aurora", "box")]
    steps = [("msg", "Operator", "api (FastAPI)", "\"Why is the Market Road pole alarming?\""),
             ("msg", "api (FastAPI)", "ai-gateway", "prompt + role"),
             ("self", "ai-gateway", "swap: Market Road pole → NODE_7"),
             ("msg", "ai-gateway", "Amazon Bedrock", "Converse(placeholders, tools)"),
             ("ret", "Amazon Bedrock", "ai-gateway", "toolUse get_node_status(NODE_7)"),
             ("self", "ai-gateway", "restore NODE_7 → node uid"),
             ("msg", "ai-gateway", "Aurora", "SELECT latest telemetry, alerts"),
             ("ret", "Aurora", "ai-gateway", "7.8 V, water 41 cm, tilt ok"),
             ("self", "ai-gateway", "swap names, coords, people in result"),
             ("msg", "ai-gateway", "Amazon Bedrock", "toolResult {NODE_7, 7.8 V, …}"),
             ("ret", "Amazon Bedrock", "ai-gateway", "\"NODE_7 reads 7.8 V (> 5 V) …\""),
             ("self", "ai-gateway", "restore: NODE_7 → Pole 14, Market Road"),
             ("ret", "ai-gateway", "api (FastAPI)", "answer"),
             ("ret", "api (FastAPI)", "Operator", "answer with real names")]
    notes = [("Amazon Bedrock", "Sees only placeholders and numbers.\nPrivateLink only · Guardrail required\ninvocation logging off", 700)]
    sequence("08-seq-bedrock-assistant", "Sequence: Bedrock assistant that can reach everything but knows nothing", parts, steps, gap=230, notes=notes)


# =====================================================================
# 9. Component diagram
# =====================================================================
def part(s, x, y, w, name, desc):
    s.rect(x, y, w, 50, fill=BLUE_SOFT)
    ix, iy = x + w - 24, y + 8
    s.rect(ix + 4, iy, 14, 18, fill="#fff"); s.rect(ix, iy + 3, 8, 4, fill="#fff"); s.rect(ix, iy + 11, 8, 4, fill="#fff")
    s.text(x + 10, y + 21, name, size=12.5, weight="600")
    s.text(x + 10, y + 39, desc, size=11, color=MUTED)


def components():
    s = Svg(1540, 740, "CIVIC-AEGIS on AWS: UML component diagram")
    component(s, 30, 70, 260, 200, "Web dashboard (React)")
    s.lines(45, 130, ["views/ + Users, Call list pages", "hooks/ live data, alerts, siren", "assistant/ panel", "same-origin API client"], size=11.5, color=MUTED, gap=17)
    component(s, 380, 60, 340, 290, "api service (FastAPI, ECS)")
    for i, (n, d) in enumerate([("routers/", "+ users.py, call_contacts.py"), ("auth/ (new)", "ALB JWT verify, role guards"),
                                ("db/", "repositories + users, contacts, audit"), ("ws fan-out", "Valkey subscribe → WebSocket")]):
        part(s, 395, 105 + i * 60, 310, n, d)
    component(s, 820, 60, 340, 290, "ingest-worker (Lambda)")
    for i, (n, d) in enumerate([("protocols/", "kinesis_consumer, normalizer"), ("analytics/", "Kalman, EWMA/CUSUM, IForest, fusion"),
                                ("core/hazards", "one voltage rule (> 5 V), tilt"), ("notify/ enqueue", "critical alert → SQS")]):
        part(s, 835, 105 + i * 60, 310, n, d)
    component(s, 380, 430, 340, 150, "ai-gateway (ECS)")
    s.lines(395, 490, ["ai/bedrock.py: Converse + tool loop", "ai/redaction.py: placeholder vault", "ai/tools.py: AssistantToolbox (existing)", "ai/ollama.py: fallback (existing)"], size=11.5, color=MUTED, gap=18)
    component(s, 820, 430, 340, 140, "call-dispatcher (Lambda)")
    s.lines(835, 490, ["notify/dispatcher.py: rounds, stop on ack", "notify/templates.py: no sensitive text", "phone numbers decrypted via KMS"], size=11.5, color=MUTED, gap=18)
    component(s, 1290, 70, 210, 90, "IoT Core + Kinesis", "external")
    component(s, 1290, 200, 210, 90, "Valkey", "datastore")
    component(s, 1290, 330, 210, 100, "Aurora PostgreSQL", "datastore")
    component(s, 1290, 475, 210, 90, "End User Messaging", "external")
    component(s, 30, 330, 260, 90, "Cognito", "external")
    component(s, 30, 470, 260, 90, "Amazon Bedrock", "external")
    component(s, 30, 620, 260, 90, "auth-challenge (Lambda)")
    s.text(45, 695, "WebAuthn create / verify", size=11, color=MUTED)

    def use(pts, txt, lx, ly, anchor="middle"):
        s.path(pts, head="open", dash="6 4")
        if txt:
            label(s, lx, ly, txt, anchor=anchor)

    use([(290, 150), (380, 150)], "REST + WebSocket", 335, 142)
    use([(290, 375), (330, 375), (330, 250), (380, 250)], "OIDC (via ALB)", 330, 320)
    use([(30, 375), (14, 375), (14, 660), (30, 660)], None, 0, 0)
    s.text(40, 598, "Cognito auth-challenge triggers", size=11, color=MUTED)
    use([(550, 350), (550, 430)], "ask()", 550, 393)
    use([(380, 515), (290, 515)], "Converse (PrivateLink)", 335, 507)
    use([(1290, 115), (1160, 115)], "batches", 1225, 107)
    use([(1160, 245), (1290, 245)], "state, publish", 1225, 237)
    use([(1160, 300), (1290, 365)], "SQL", 1215, 320)
    use([(990, 350), (990, 430)], "SQS critical-alerts", 990, 393)
    use([(1160, 520), (1290, 520)], "SendVoiceMessage", 1225, 512)
    use([(1160, 450), (1225, 450), (1225, 395), (1290, 395)], "SQL", 1225, 470)
    use([(720, 290), (770, 290), (770, 45), (1520, 45), (1520, 245), (1500, 245)], "subscribe packets", 1140, 49)
    use([(720, 330), (760, 330), (760, 625), (1255, 625), (1255, 410), (1290, 410)], "SQL (RDS Proxy)", 1000, 629)
    use([(720, 560), (790, 560), (790, 600), (1270, 600), (1270, 420), (1290, 420)], "tool queries", 1000, 604)
    s.save("09-components")


deployment(); use_cases(); classes(); state_machine()
seq_ingest(); seq_login(); seq_calls(); seq_bedrock(); components()
print("ok", sorted(p.name for p in OUT.glob("*.svg")))
