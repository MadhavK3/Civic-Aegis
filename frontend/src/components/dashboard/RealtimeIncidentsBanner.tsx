import React from 'react';
import { ExternalLink, Zap, AlertTriangle, Activity } from 'lucide-react';
import type { PoleId, TelemetryPacket, PoleState } from '../../types/telemetry';

interface RealtimeIncidentsBannerProps {
  latestPole1: TelemetryPacket | null;
  latestPole2: TelemetryPacket | null;
  latestPole3: TelemetryPacket | null;
  poleStateMap: Record<PoleId, PoleState>;
  onJumpToPole: (poleId: PoleId) => void;
}

export const RealtimeIncidentsBanner: React.FC<RealtimeIncidentsBannerProps> = ({
  latestPole1,
  latestPole2,
  latestPole3,
  poleStateMap,
  onJumpToPole
}) => {
  const realTimeIncidents = React.useMemo(() => {
    const allPackets: Record<PoleId, TelemetryPacket | null> = {
      1: latestPole1,
      2: latestPole2,
      3: latestPole3
    };

    const voltagePoles: PoleId[] = [];
    const gridOvervoltagePoles: PoleId[] = [];
    const downPoles: PoleId[] = [];
    const mlAnomalyPoles: PoleId[] = [];
    const offlinePoles: PoleId[] = [];

    ([1, 2, 3] as PoleId[]).forEach((id) => {
      const pkt = allPackets[id];
      const st = poleStateMap[id];

      if (st?.isOffline) {
        offlinePoles.push(id);
      } else {
        if (st?.isDown || pkt?.is_upright === false) downPoles.push(id);
        if (id === 1 && (pkt?.voltage ?? 0) > 5.0) voltagePoles.push(id);
        if (id === 2 && (pkt?.voltage ?? 0) > 260.0) gridOvervoltagePoles.push(id);
        if (pkt?.is_ml_anomaly) mlAnomalyPoles.push(id);
      }
    });

    return [
      ...(voltagePoles.length > 0 ? [{
        id: 'voltage',
        title: 'Stray Voltage Leakage Emergency (>5V ZMPT101B)',
        severity: 'critical' as const,
        description: 'Pole 1 ZMPT101B leakage probe exceeded 5.0V. Sub-cutoff readings elsewhere do not prove floodwater is safe.',
        poles: voltagePoles,
        icon: Zap
      }] : []),
      ...(gridOvervoltagePoles.length > 0 ? [{
        id: 'grid_overvoltage',
        title: 'Grid Overvoltage Surge (>260V PZEM-004T)',
        severity: 'critical' as const,
        description: 'Pole 2 mains line voltage exceeded 260V utility tolerance.',
        poles: gridOvervoltagePoles,
        icon: Zap
      }] : []),
      ...(downPoles.length > 0 ? [{
        id: 'down',
        title: 'Structural Pole Collapse / Tilt Detection',
        severity: 'critical' as const,
        description: 'Upright orientation lost. Tilt / IMU sensor reported horizontal inclination.',
        poles: downPoles,
        icon: AlertTriangle
      }] : []),
      ...(mlAnomalyPoles.length > 0 ? [{
        id: 'ml_anomaly',
        title: 'Isolation Forest Multivariate Anomaly',
        severity: 'warning' as const,
        description: 'Unsupervised ML scoring flagged abnormal multi-sensor correlation drift.',
        poles: mlAnomalyPoles,
        icon: Activity
      }] : []),
      ...(offlinePoles.length > 0 ? [{
        id: 'offline',
        title: 'Mesh Node Heartbeat Timeout',
        severity: 'warning' as const,
        description: 'Telemetry packets stopped arriving for >7 seconds. Possible power or radio loss.',
        poles: offlinePoles,
        icon: AlertTriangle
      }] : [])
    ];
  }, [latestPole1, latestPole2, latestPole3, poleStateMap]);

  if (realTimeIncidents.length === 0) return null;

  return (
    <div
      style={{
        backgroundColor: '#ffffff',
        border: '1px solid #e6edf5',
        borderRadius: '14px',
        padding: '16px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        boxShadow: '0 6px 24px rgba(15, 45, 90, 0.06), 0 1px 2px rgba(15, 45, 90, 0.04)'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: '#ef4444',
              boxShadow: '0 0 0 3px rgba(239,68,68,0.14)'
            }}
          />
          <h3 style={{ fontSize: '14px', fontWeight: '700', color: '#0f172a', margin: 0 }}>
            Real-Time Hardware Sensor State (Current Scan)
          </h3>
        </div>
        <span style={{ fontSize: '12px', color: '#64748b' }}>
          {`${realTimeIncidents.length} active physical hazards`}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {realTimeIncidents.map((incident) => {
          const Icon = incident.icon;
          const isCrit = incident.severity === 'critical';
          return (
            <div
              key={incident.id}
              style={{
                backgroundColor: isCrit ? '#fef2f2' : '#fffbeb',
                border: isCrit ? '1px solid #fca5a5' : '1px solid #fde68a',
                borderLeft: `4px solid ${isCrit ? '#dc2626' : '#d97706'}`,
                borderRadius: '8px',
                padding: '12px 16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: isCrit ? '#fef2f2' : '#fffbeb',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isCrit ? '#dc2626' : '#b45309',
                    flexShrink: 0
                  }}
                >
                  <Icon style={{ width: '18px', height: '18px' }} />
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '13px', fontWeight: '700', color: '#0f172a' }}>
                      {incident.title}
                    </span>
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: '700',
                        textTransform: 'uppercase',
                        padding: '1px 6px',
                        borderRadius: '4px',
                        backgroundColor: isCrit ? '#fef2f2' : '#fffbeb',
                        color: isCrit ? '#dc2626' : '#b45309'
                      }}
                    >
                      LIVE
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                    {incident.description}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {incident.poles.map((p) => (
                  <button
                    key={p}
                    onClick={() => onJumpToPole(p)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '5px 10px',
                      borderRadius: '8px',
                      border: '1px solid #d5dfeb',
                      backgroundColor: '#ffffff',
                      color: '#0f172a',
                      fontSize: '11px',
                      fontWeight: '600',
                      cursor: 'pointer'
                    }}
                  >
                    <span>Jump to Pole {p}</span>
                    <ExternalLink style={{ width: '11px', height: '11px' }} />
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
