import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Box, Tag, RotateCcw, Wifi, WifiOff, MapPin, Zap, Droplet, Activity, Gauge, Network, Clock, Plug, Radio } from 'lucide-react';
import type { PoleId, PoleState, TelemetryPacket } from '../../../types/telemetry';
import type { PoleGeoConfig } from '../../../constants/mapConfig';
import type { PoleMapStatus } from '../LeafletPoleMap';
import { PoleScene, type PoleSceneState, type SceneNeighbour } from './PoleScene';
import { hardwareFor, moduleReading, moduleState, reading, MODULE_STATE_LABEL, type ModuleState } from './poleHardware';
import './poleInspection.css';

export interface PoleInspectionOverlayProps {
  poleId: PoleId;
  /** Screen point (relative to the overlay) the reveal grows from: the clicked marker */
  origin: { x: number; y: number } | null;
  poles: PoleGeoConfig[];
  packets: Record<number, TelemetryPacket | null>;
  poleStateMap: Record<number, PoleState>;
  statusByPole: Record<number, PoleMapStatus>;
  rootHubId?: number;
  onSwitchPole: (id: PoleId) => void;
  onClose: () => void;
}

const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

const bearing = (a: PoleGeoConfig, b: PoleGeoConfig) => {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};

const haversine = (a: PoleGeoConfig, b: PoleGeoConfig) => {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const coords = (p: PoleGeoConfig) =>
  `${Math.abs(p.lat).toFixed(4)}° ${p.lat >= 0 ? 'N' : 'S'}, ${Math.abs(p.lng).toFixed(4)}° ${p.lng >= 0 ? 'E' : 'W'}`;

const formatDistance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);

const formatStamp = (ts: number) =>
  new Date(ts * 1000).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });

const connectedNumber = (pkt: TelemetryPacket | null, key: 'pitch' | 'roll') => {
  if (!pkt) return null;
  const entry = pkt.sensors?.[key];
  if (entry && entry.status === 'NOT_CONNECTED') return null;
  const v = pkt[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

const STATE_TONE: Record<ModuleState, string> = {
  live: 'live',
  stale: 'stale',
  not_connected: 'muted',
  not_reported: 'muted',
  no_data: 'muted'
};

const PoleInspectionOverlay: React.FC<PoleInspectionOverlayProps> = ({
  poleId,
  origin,
  poles,
  packets,
  poleStateMap,
  statusByPole,
  rootHubId = 3,
  onSwitchPole,
  onClose
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PoleScene | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const lastPacketKey = useRef<Record<number, string>>({});
  const [webglError, setWebglError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [reducedMotion] = useState(prefersReducedMotion);

  const pole = poles.find((p) => p.id === poleId) ?? poles[0];
  const isRoot = pole.id === rootHubId;
  const packet = packets[pole.id] ?? null;
  const poleState = poleStateMap[pole.id];
  const online = Boolean(statusByPole[pole.id]?.online);
  const hazard = statusByPole[pole.id]?.hazard ?? null;

  const modules = useMemo(
    () => hardwareFor(pole.id).map((spec) => ({ spec, state: moduleState(spec, packet, online), reading: moduleReading(spec, packet) })),
    [pole.id, packet, online]
  );

  const neighbours: (SceneNeighbour & { pole: PoleGeoConfig })[] = useMemo(() => {
    const others = isRoot ? poles.filter((p) => p.id !== rootHubId) : poles.filter((p) => p.id === rootHubId);
    return others.map((p) => ({
      id: p.id,
      pole: p,
      isRoot: p.id === rootHubId,
      online: Boolean(statusByPole[p.id]?.online),
      distanceM: haversine(pole, p),
      bearingDeg: bearing(pole, p)
    }));
  }, [isRoot, poles, rootHubId, statusByPole, pole]);

  const close = useCallback(() => {
    if (reducedMotion) onClose();
    else setClosing(true);
  }, [onClose, reducedMotion]);

  // animationend is skipped in background tabs and can lag on software-rendered WebGL; never trap the operator
  useEffect(() => {
    if (!closing) return;
    const id = window.setTimeout(onClose, 650);
    return () => window.clearTimeout(id);
  }, [closing, onClose]);

  // Scene lifecycle: one WebGL context for the life of the overlay
  useEffect(() => {
    const host = stageRef.current;
    if (!host) return;
    let scene: PoleScene | null = null;
    try {
      scene = new PoleScene(host, { reducedMotion });
      sceneRef.current = scene;
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL is not available in this browser.');
    }
    return () => {
      scene?.dispose();
      sceneRef.current = null;
    };
  }, [reducedMotion]);

  useEffect(() => {
    const tilt = reading(packet, 'tilt_angle');
    const pitch = connectedNumber(packet, 'pitch');
    const roll = connectedNumber(packet, 'roll');
    const depth = reading(packet, 'water_depth');
    const state: PoleSceneState = {
      poleId: pole.id,
      isRoot,
      online,
      modules,
      neighbours,
      pitchDeg: tilt !== null ? pitch : null,
      rollDeg: tilt !== null ? roll : null,
      tiltedBySwitch: packet?.is_upright === false,
      waterDepthCm: depth,
      showLabels
    };
    sceneRef.current?.setState(state);
  }, [pole.id, isRoot, online, modules, neighbours, packet, showLabels]);

  // Fire animations only when a genuinely new packet lands
  const packetKeys = poles.map((p) => {
    const pk = packets[p.id];
    return pk ? `${p.id}:${pk.seq}:${pk.timestamp}` : `${p.id}:none`;
  });
  const packetSignature = packetKeys.join('|');
  useEffect(() => {
    for (const key of packetSignature.split('|')) {
      const [idText] = key.split(':');
      const id = Number(idText);
      const prev = lastPacketKey.current[id];
      lastPacketKey.current[id] = key;
      if (prev !== undefined && prev !== key && !key.endsWith(':none')) sceneRef.current?.emitPacket(id);
    }
  }, [packetSignature]);

  useEffect(() => {
    backRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  const voltage = reading(packet, 'voltage');
  const depth = reading(packet, 'water_depth');
  const power = reading(packet, 'power');
  const tiltAngle = reading(packet, 'tilt_angle');
  const upright = packet?.is_upright;
  const secondsSince = poleState?.secondsSince ?? null;

  const orientation =
    upright === null || upright === undefined
      ? null
      : `${upright ? 'Upright' : 'Tilted'}${tiltAngle !== null ? ` · ${tiltAngle.toFixed(1)}°` : ''}`;

  const relayCount = neighbours.length;
  const relaysOnline = neighbours.filter((n) => n.online).length;
  const mesh = isRoot
    ? packet || relaysOnline > 0
      ? { text: `Root sink · forwarding ${relaysOnline} of ${relayCount} relays`, ok: relaysOnline > 0 || online }
      : { text: 'No traffic received', ok: null }
    : !packet
      ? { text: 'Never seen on the mesh', ok: null }
      : online
        ? { text: `Reaching P${rootHubId} Root Hub`, ok: true }
        : { text: `Lost · last packet ${secondsSince ?? '?'} s ago`, ok: false };

  const powerStatus = !packet
    ? { text: 'Unknown · no packets', ok: null }
    : online
      ? { text: 'Powered · transmitting', ok: true }
      : { text: `Unknown · silent ${secondsSince ?? '?'} s`, ok: false };

  const value = (v: number | null, unit: string, digits = 1) => (v === null ? null : `${v.toFixed(digits)} ${unit}`);

  const rows: { icon: React.ReactNode; label: string; text: string | null; ok?: boolean | null }[] = [
    { icon: <Zap size={15} />, label: 'Voltage', text: value(voltage, 'V') },
    { icon: <Droplet size={15} />, label: 'Water depth', text: value(depth, 'cm') },
    { icon: <Activity size={15} />, label: 'Active power', text: value(power, 'W') },
    { icon: <Gauge size={15} />, label: 'Orientation', text: orientation, ok: upright === undefined || upright === null ? null : upright },
    { icon: <Network size={15} />, label: 'Mesh connectivity', text: mesh.text, ok: mesh.ok },
    { icon: <Plug size={15} />, label: 'Power status', text: powerStatus.text, ok: powerStatus.ok }
  ];

  const style = {
    '--ox': origin ? `${origin.x}px` : '50%',
    '--oy': origin ? `${origin.y}px` : '50%'
  } as React.CSSProperties;

  return (
    <div
      className={`nk-pole3d${closing ? ' nk-pole3d--closing' : ''}${reducedMotion ? ' nk-pole3d--still' : ''}`}
      style={style}
      role="dialog"
      aria-modal="false"
      aria-label={`3D inspection of ${pole.name}`}
      onAnimationEnd={(e) => {
        if (closing && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="nk-pole3d__stage">
        <div ref={stageRef} className="nk-pole3d__canvas" />

        {webglError && (
          <div className="nk-pole3d__fallback">
            <Box size={28} />
            <strong>3D view unavailable</strong>
            <span>WebGL could not start in this browser ({webglError}). Live pole data is still shown on the right.</span>
          </div>
        )}

        <div className="nk-pole3d__toolbar">
          <button ref={backRef} type="button" className="nk-pole3d__back" onClick={close}>
            <ArrowLeft size={17} /> Back to map
          </button>
          <div className="nk-pole3d__tabs" role="tablist" aria-label="Inspect pole">
            {poles.map((p) => {
              const st = statusByPole[p.id];
              return (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={p.id === pole.id}
                  onClick={() => onSwitchPole(p.id as PoleId)}
                  title={`${p.name}: ${st?.online ? 'online' : 'offline'}`}
                >
                  <i className={st?.online ? (p.id === rootHubId ? 'is-root' : 'is-relay') : 'is-offline'} />P{p.id}
                </button>
              );
            })}
          </div>
          <div className="nk-pole3d__tools">
            <button type="button" aria-pressed={showLabels} onClick={() => setShowLabels((v) => !v)} title="Component labels">
              <Tag size={15} /> Labels
            </button>
            <button type="button" onClick={() => sceneRef.current?.resetView()} title="Replay camera approach">
              <RotateCcw size={15} /> Reset view
            </button>
          </div>
        </div>

        <div className="nk-pole3d__caption">
          <span className="nk-pole3d__dot nk-pole3d__dot--pulse" /> Mesh pulse = a packet that actually arrived
          <span className="nk-pole3d__dot nk-pole3d__dot--ping" /> Ultrasonic ping on each water-depth reading
          <span className="nk-pole3d__hint">Drag to orbit · scroll to zoom</span>
        </div>
      </div>

      <aside className="nk-pole3d__info" aria-label={`${pole.name} details`}>
        <header className="nk-pole3d__head">
          <span className={`nk-pole3d__badge-icon${online ? ' is-online' : ''}`}>{online ? <Wifi size={24} /> : <WifiOff size={22} />}</span>
          <div>
            <div className="nk-pole3d__title">
              <h3>P{pole.id}</h3>
              <span className={`nk-pole3d__status ${online ? 'is-online' : 'is-offline'}`}>{online ? 'ONLINE' : 'OFFLINE'}</span>
            </div>
            <p>{isRoot ? 'Root Hub' : 'Relay Pole'} · {pole.role}</p>
          </div>
        </header>
        {hazard && <div className="nk-pole3d__hazard">{hazard}</div>}

        <dl className="nk-pole3d__list">
          <div>
            <dt><MapPin size={15} /> GPS coordinates</dt>
            <dd title="Configured installation coordinates (telemetry carries no GPS fix)">{coords(pole)}<small>configured site position</small></dd>
          </div>
          {rows.map((r) => (
            <div key={r.label}>
              <dt>{r.icon} {r.label}</dt>
              <dd className={r.text === null ? 'is-muted' : r.ok === true ? 'is-ok' : r.ok === false ? 'is-bad' : undefined}>{r.text ?? 'Not Connected'}</dd>
            </div>
          ))}
          <div>
            <dt><Clock size={15} /> Last telemetry</dt>
            <dd className={packet ? undefined : 'is-muted'}>
              {packet ? formatStamp(packet.timestamp) : 'No packets received'}
              {packet && secondsSince !== null && <small>{secondsSince} s ago{packet.mesh_node_id ? ` · node ${packet.mesh_node_id}` : ''}</small>}
            </dd>
          </div>
        </dl>

        <section className="nk-pole3d__section">
          <h4><Radio size={15} /> Connected nodes</h4>
          {neighbours.map((n) => (
            <button key={n.id} type="button" className="nk-pole3d__node" onClick={() => onSwitchPole(n.id as PoleId)}>
              <i className={n.online ? (n.isRoot ? 'is-root' : 'is-relay') : 'is-offline'} />
              <span>P{n.id} · {n.isRoot ? 'Root Hub' : 'Relay'}</span>
              <em>{formatDistance(n.distanceM)} · {n.online ? 'Online' : 'Offline'}</em>
            </button>
          ))}
        </section>

        <section className="nk-pole3d__section">
          <h4><Box size={15} /> Hardware on this pole</h4>
          <ul className="nk-pole3d__hw">
            {modules.map((m) => (
              <li key={m.spec.id}>
                <span>
                  <b>{m.spec.part}</b>
                  <small>{m.spec.purpose}</small>
                </span>
                <em className={`tone-${STATE_TONE[m.state]}`}>{MODULE_STATE_LABEL[m.state]}</em>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
};

export default PoleInspectionOverlay;
