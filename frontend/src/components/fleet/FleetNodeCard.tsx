import React, { useEffect, useId, useRef, useState } from 'react';
import {
  RadioTower,
  MoreVertical,
  Clock,
  Network,
  Share2,
  Activity,
  Zap,
  Droplet,
  RotateCcw,
  Waves,
  Radio,
  BarChart3,
  ArrowRight,
  RefreshCw,
  ExternalLink,
  Maximize
} from 'lucide-react';
import type { PoleId, TelemetryPacket, PoleState } from '../../types/telemetry';
import type { NodeInfo, SensorKind } from '../../state/nodes';
import { FleetMapThumb } from './FleetMapThumb';
import { useConnectionCheck } from './useConnectionCheck';

export interface FleetAccent {
  border: string;
  soft: string;
  wave: [string, string];
}

interface FleetNodeCardProps {
  node: NodeInfo;
  name: string;
  type: string;
  packet: TelemetryPacket | null;
  state?: PoleState;
  isRoot: boolean;
  accent: FleetAccent;
  site: { lat: number; lng: number } | null;
  onSelectPole: (id: PoleId) => void;
  onExpandMap: (id: PoleId) => void;
}

type Reading =
  | { kind: 'value'; text: string }
  | { kind: 'not_connected' }
  | { kind: 'none' };

type NumericField = 'voltage' | 'current_a' | 'water_depth' | 'tilt_angle';

const SCHEMA_KEY: Record<NumericField, string> = {
  voltage: 'voltage',
  current_a: 'current',
  water_depth: 'water_depth',
  tilt_angle: 'tilt_angle'
};

const numeric = (pkt: TelemetryPacket | null, field: NumericField, format: (v: number) => string): Reading => {
  if (!pkt) return { kind: 'none' };
  if (pkt.sensors?.[SCHEMA_KEY[field]]?.status === 'NOT_CONNECTED') return { kind: 'not_connected' };
  const v = pkt[field];
  return typeof v === 'number' && Number.isFinite(v) ? { kind: 'value', text: format(v) } : { kind: 'not_connected' };
};

const tiltSwitch = (pkt: TelemetryPacket | null): Reading => {
  if (!pkt) return { kind: 'none' };
  if (pkt.is_upright === null || pkt.is_upright === undefined) return { kind: 'not_connected' };
  return { kind: 'value', text: pkt.is_upright ? 'Upright' : 'Tilted' };
};

const relativeAge = (seconds: number) => {
  if (seconds < 10) return 'Just now';
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
};

/** Re-renders on an interval so relative times stay honest without new packets. */
const useNow = (intervalMs: number) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
};

export const FleetNodeCard: React.FC<FleetNodeCardProps> = ({
  node,
  name,
  type,
  packet,
  state,
  isRoot,
  accent,
  site,
  onSelectPole,
  onExpandMap
}) => {
  const id = node.uid;
  const now = useNow(5000);
  const online = Boolean(packet) && state?.isOffline === false;
  const isDown = Boolean(state?.isDown);
  const ageSeconds = packet ? Math.max(0, Math.round(now / 1000 - packet.timestamp)) : null;
  const { checking, report, run } = useConnectionCheck(id, state?.secondsSince ?? ageSeconds, Boolean(packet));

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const gradientId = useId();

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const badge = isDown && packet
    ? { cls: 'is-hazard', text: 'TILTED' }
    : online
      ? { cls: 'is-online', text: 'ONLINE' }
      : { cls: 'is-offline', text: 'OFFLINE' };

  const lastSeen = packet && ageSeconds !== null ? relativeAge(ageSeconds) : 'Waiting for data';
  const lastSeenTitle = packet ? new Date(packet.timestamp * 1000).toLocaleString() : 'No packet received from this node yet';
  const meshNodeId = String(packet?.mesh_node_id ?? node.hardware_id ?? 'Not linked');

  const fitted = (...kinds: SensorKind[]) => kinds.some((k) => node.sensors.includes(k));
  const allRows: { key: string; label: string; show: boolean; icon: React.ReactNode; reading: Reading }[] = [
    { key: 'voltage', label: 'Water probe voltage', show: fitted('voltage', 'power_meter'), icon: <Zap size={19} color="#f59e0b" fill="#fcd34d" />, reading: numeric(packet, 'voltage', (v) => `${v.toFixed(2)} V`) },
    { key: 'current', label: 'Current', show: fitted('power_meter'), icon: <Droplet size={19} color="#2563eb" fill="#3b82f6" />, reading: numeric(packet, 'current_a', (v) => `${v.toFixed(3)} A`) },
    { key: 'tilt', label: 'Tilt switch', show: fitted('tilt_switch'), icon: <RotateCcw size={19} color="#14b8a6" strokeWidth={2.4} />, reading: tiltSwitch(packet) },
    { key: 'depth', label: 'Water depth', show: fitted('water_depth'), icon: <Waves size={19} color="#2563eb" strokeWidth={2.4} />, reading: numeric(packet, 'water_depth', (v) => `${v.toFixed(1)} cm`) },
    { key: 'imu', label: 'Tilt angle', show: fitted('tilt_angle'), icon: <Radio size={19} color="#2563eb" strokeWidth={2.4} />, reading: numeric(packet, 'tilt_angle', (v) => `${v.toFixed(1)}°`) }
  ];
  const rows = allRows.filter((r) => r.show);

  const rawScore = packet?.anomaly_score;
  const score = typeof rawScore === 'number' && Number.isFinite(rawScore) ? rawScore : null;

  const valueClass = (r: Reading) => (r.kind === 'none' ? 'is-none' : r.kind === 'not_connected' ? 'is-nc' : online ? '' : 'is-stale');
  const dotClass = (r: Reading) => (r.kind !== 'value' ? (r.kind === 'none' ? '' : 'is-off') : online ? 'is-live' : 'is-stale');

  const action = !online
    ? { cls: 'is-outline', label: 'Check Connection', icon: <RefreshCw size={18} className={checking ? 'nk-fleet-spin' : undefined} />, onClick: run }
    : isRoot
      ? { cls: 'is-navy', label: 'View Live Data', icon: <BarChart3 size={18} />, onClick: () => onSelectPole(id) }
      : { cls: 'is-soft', label: 'View Detailed Analytics', icon: <BarChart3 size={18} />, onClick: () => onSelectPole(id) };

  const style = { '--accent': accent.border, '--accent-soft': accent.soft } as React.CSSProperties;

  return (
    <article className={`nk-fleet-card${isDown && packet ? ' is-hazard' : ''}`} style={style} aria-label={`${name}, ${badge.text.toLowerCase()}`}>
      <svg className="nk-fleet-card__wave" viewBox="0 0 400 96" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={accent.wave[0]} stopOpacity="0.05" />
            <stop offset="1" stopColor={accent.wave[1]} stopOpacity="0.5" />
          </linearGradient>
        </defs>
        <path d="M0 52 C 70 24, 150 70, 230 44 S 350 18, 400 40 L 400 96 L 0 96 Z" fill={`url(#${gradientId})`} />
        <path d="M0 70 C 90 50, 170 88, 260 64 S 360 56, 400 66 L 400 96 L 0 96 Z" fill={accent.wave[1]} fillOpacity="0.22" />
      </svg>

      <header className="nk-fleet-card__head">
        <span className="nk-fleet-card__avatar">
          <RadioTower size={28} strokeWidth={2.2} />
        </span>
        <div className="nk-fleet-card__title">
          <div className="nk-fleet-card__title-row">
            <h3 title={name}>{name}</h3>
            <span className={`nk-fleet-badge ${badge.cls}`}>
              <i />
              {badge.text}
            </span>
          </div>
          <p>{type}</p>
        </div>
        <div className="nk-fleet-menu" ref={menuRef}>
          <button
            type="button"
            className="nk-fleet-menu__btn"
            aria-label={`Actions for ${name}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <MoreVertical size={18} />
          </button>
          {menuOpen && (
            <div className="nk-fleet-menu__list" role="menu" id={menuId}>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onSelectPole(id);
                }}
              >
                <ExternalLink size={16} /> Open dashboard graphs
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  void run();
                }}
              >
                <RefreshCw size={16} /> Check connection
              </button>
              {site && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onExpandMap(id);
                  }}
                >
                  <Maximize size={16} /> Expand site map
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {site && <FleetMapThumb poleId={id} lat={site.lat} lng={site.lng} online={online} onExpand={() => onExpandMap(id)} />}

      <div className="nk-fleet-meta">
        <div title={lastSeenTitle}>
          <Clock size={18} />
          <div>
            <span>Last Seen</span>
            <strong>{lastSeen}</strong>
          </div>
        </div>
        <div>
          <Share2 size={18} />
          <div>
            <span>Node number</span>
            <strong>{node.number}</strong>
          </div>
        </div>
        <div title={packet ? 'Hardware ID reported by the board' : 'Reported with the first packet'}>
          <Network size={18} />
          <div>
            <span>Hardware ID</span>
            <strong>{meshNodeId}</strong>
          </div>
        </div>
      </div>

      <section className="nk-fleet-sensors" aria-label="Sensors connectivity">
        <div className="nk-fleet-sensors__head">
          <h4>
            <Activity size={22} strokeWidth={2.4} /> Sensors Connectivity
          </h4>
          <span className={`nk-fleet-state ${online ? 'is-active' : 'is-inactive'}`}>
            <i />
            {online ? 'Active' : 'Inactive'}
          </span>
        </div>
        <ul>
          {rows.map((r) => (
            <li key={r.key}>
              {r.icon}
              <span className="nk-fleet-sensors__label">{r.label}</span>
              <span
                className={`nk-fleet-sensors__value ${valueClass(r.reading)}`}
                title={r.reading.kind === 'value' && !online ? 'Last known value: node is offline' : undefined}
              >
                {r.reading.kind === 'value' ? r.reading.text : r.reading.kind === 'not_connected' ? 'Not Connected' : 'No data'}
              </span>
              <span className={`nk-fleet-dot ${dotClass(r.reading)}`} aria-hidden="true" />
            </li>
          ))}
          <li>
            <BarChart3 size={19} color="#db2777" strokeWidth={2.6} />
            <span className="nk-fleet-sensors__label">ML Anomaly Score</span>
            {score !== null ? (
              <span
                className={`nk-fleet-ml ${!online ? 'is-stale' : packet?.is_ml_anomaly ? 'is-anomaly' : 'is-normal'}`}
                title={`Isolation Forest risk ${score.toFixed(3)}${online ? '' : ' (last known)'}`}
              >
                {packet?.is_ml_anomaly ? 'Anomaly' : 'Normal'}, {score.toFixed(2)}
              </span>
            ) : (
              <span className="nk-fleet-sensors__value is-none">No data</span>
            )}
            <span className={`nk-fleet-dot ${score !== null ? (online ? 'is-live' : 'is-stale') : ''}`} aria-hidden="true" />
          </li>
        </ul>
      </section>

      <div className="nk-fleet-card__foot">
        {report && (
          <div className="nk-fleet-diag" role="status" aria-live="polite">
            {report.lines.map((line) => (
              <div key={line.text}>
                <i className={line.level} />
                <span>{line.text}</span>
              </div>
            ))}
            <small>Checked {report.checkedAt.toLocaleTimeString()}</small>
          </div>
        )}
        <button type="button" className={`nk-fleet-action ${action.cls}`} onClick={() => void action.onClick()} disabled={checking && !online}>
          {action.icon}
          {checking && !online ? 'Checking' : action.label}
          {online && <ArrowRight size={18} />}
        </button>
      </div>
    </article>
  );
};
