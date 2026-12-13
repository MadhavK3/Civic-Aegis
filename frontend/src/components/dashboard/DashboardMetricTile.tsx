import React from 'react';
import {
  Zap,
  ShieldCheck,
  AlertTriangle,
  Waves,
  Compass,
  Move3d,
  Activity
} from 'lucide-react';
import type { TelemetryPacket } from '../../types/telemetry';
import type { DashboardCardConfig, MetricKey } from '../../types/dashboard';
import { AVAILABLE_METRICS } from '../../constants/dashboardDefaults';
import { MetricCard } from '../MetricCard';

interface DashboardMetricTileProps {
  card: DashboardCardConfig;
  index: number;
  latest: TelemetryPacket | null;
  onRemoveCard: (id: string) => void;
  isDragging: boolean;
}

export const DashboardMetricTile: React.FC<DashboardMetricTileProps> = ({
  card,
  latest,
  onRemoveCard,
  isDragging
}) => {
  const mKey = card.metricKey as MetricKey;
  const def = AVAILABLE_METRICS.find((m) => m.key === mKey) || {
    key: mKey,
    title: mKey.toUpperCase(),
    unit: '',
    subtitle: '',
    domain: 'motion'
  };

  let icon = <Activity style={{ width: '18px', height: '18px', color: '#64748b' }} />;
  let isHazard = false;
  let hazardText = '';
  let hazardBorderColor: string | undefined;
  let hazardBgColor: string | undefined;
  let accentColor = '#0f172a';
  let customValueDisplay: React.ReactNode = undefined;
  const val: number | null | undefined = latest ? (latest as any)[mKey] : null;

  if (mKey === 'voltage') {
    const poleId = latest?.pole_id ?? card.poleId;
    if (poleId === 2) {
      isHazard = !!(val !== null && val !== undefined && val > 260.0);
      hazardText = 'GRID OVERVOLTAGE (>260V)';
    } else {
      isHazard = !!(val !== null && val !== undefined && val > 5.0);
      hazardText = 'STRAY VOLTAGE LEAKAGE';
    }
    hazardBorderColor = '#f87171';
    hazardBgColor = '#fef2f2';
    icon = <Zap style={{ width: '18px', height: '18px', color: isHazard ? '#dc2626' : '#b45309' }} />;
  } else if (mKey === 'current_ma' || mKey === 'power' || mKey === 'energy' || mKey === 'frequency' || mKey === 'pf') {
    accentColor = '#7c3aed';
    icon = <Zap style={{ width: '18px', height: '18px', color: '#7c3aed' }} />;
  } else if (mKey === 'is_upright') {
    const isUprightDown = latest?.is_upright === false;
    isHazard = isUprightDown;
    hazardText = 'Pole Down / Tilt Detected';
    icon = isUprightDown ? (
      <AlertTriangle style={{ width: '18px', height: '18px', color: '#dc2626' }} />
    ) : (
      <ShieldCheck style={{ width: '18px', height: '18px', color: '#059669' }} />
    );
    customValueDisplay = (
      <div style={{ fontSize: '1.6rem', fontWeight: '700', color: isUprightDown ? '#dc2626' : latest?.is_upright ? '#059669' : '#64748b' }}>
        {latest?.is_upright === true ? 'UPRIGHT' : latest?.is_upright === false ? 'TILT ALERT' : (
          <span style={{ fontSize: '13px', fontWeight: '500', color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#cbd5e1' }} />
            Not Connected
          </span>
        )}
      </div>
    );
  } else if (mKey === 'tilt_angle' || mKey === 'pitch' || mKey === 'roll') {
    accentColor = '#7c3aed';
    icon = <Compass style={{ width: '18px', height: '18px', color: '#7c3aed' }} />;
    if (mKey === 'tilt_angle') {
      isHazard = !!(val !== null && val !== undefined && val >= 15.0);
      hazardText = 'Structural Tilt Exceeded';
      hazardBorderColor = '#f87171';
      hazardBgColor = '#fef2f2';
      icon = <AlertTriangle style={{ width: '18px', height: '18px', color: isHazard ? '#dc2626' : '#7c3aed' }} />;
    }
  } else if (mKey === 'water_depth') {
    accentColor = '#2563eb';
    icon = <Waves style={{ width: '18px', height: '18px', color: '#2563eb' }} />;
  } else if (mKey === 'anomaly_score') {
    accentColor = '#7c3aed';
    isHazard = Boolean(latest?.is_ml_anomaly);
    hazardText = 'Isolation Forest Anomaly';
    hazardBorderColor = '#f87171';
    hazardBgColor = '#fef2f2';
    icon = <Activity style={{ width: '18px', height: '18px', color: isHazard ? '#dc2626' : '#7c3aed' }} />;
  } else if (mKey.startsWith('accel_') || mKey.startsWith('gyro_')) {
    accentColor = '#0891b2';
    icon = <Move3d style={{ width: '18px', height: '18px', color: '#0891b2' }} />;
  }

  return (
    <MetricCard
      key={card.id}
      title={def.title}
      value={val}
      unit={def.unit}
      icon={icon}
      subtitle={def.subtitle}
      isHazard={isHazard}
      hazardText={hazardText}
      hazardBorderColor={hazardBorderColor}
      hazardBgColor={hazardBgColor}
      accentColor={accentColor}
      customValueDisplay={customValueDisplay}
      onRemove={() => onRemoveCard(card.id)}
      isDragging={isDragging}
    />
  );
};
