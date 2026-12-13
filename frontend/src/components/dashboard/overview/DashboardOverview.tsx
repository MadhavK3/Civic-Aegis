import React, { useMemo } from 'react';
import { Waves, TriangleAlert, Droplet, ShieldCheck } from 'lucide-react';
import type { PersistentAlert, PoleId, PoleState, TelemetryPacket, WebSocketFloodForecast } from '../../../types/telemetry';
import { KpiCard } from '../../ui/primitives';
import { colors } from '../../../theme/tokens';
import {
  POLE_IDS,
  classifyPole,
  hasDepthSensor,
  useDatabaseConnected,
  useRollingSample,
  useSiteThresholds,
  type PoleConditionInfo
} from '../../../hooks/useNirikshaStatus';
import { LiveSensorMapCard } from './LiveSensorMapCard';
import { RealtimeIncidentsBanner } from '../RealtimeIncidentsBanner';
import { PoleSpotlightCard } from './PoleSpotlightCard';
import { RecentAlertsCard, SystemStatusCard, AnalyticsOverviewCard, SensorHealthCard } from './OverviewCards';
import { WaterLevelForecastCard } from './WaterLevelForecastCard';

interface DashboardOverviewProps {
  latestByPole: Record<PoleId, TelemetryPacket | null>;
  poleStateMap: Record<PoleId, PoleState>;
  forecastByPole: Partial<Record<PoleId, WebSocketFloodForecast>>;
  telemetryHistory: TelemetryPacket[];
  alerts: PersistentAlert[];
  unresolvedCount: number;
  selectedPoleId: PoleId;
  onSelectPole: (id: PoleId) => void;
  wsConnected: boolean;
  serialConnected: boolean;
  mqttConnected: boolean;
  /** The simulator is the selected stream, so no hardware link is expected */
  simulated?: boolean;
  onViewAlerts: () => void;
  onViewMap: () => void;
}

/** Change across the sampled window; hidden until there are two real samples. */
const windowDelta = (samples: number[]) => (samples.length >= 2 ? samples[samples.length - 1] - samples[0] : null);
const SAMPLE_MS = 15000;
const deltaTitle = (n: number) => `Change over the last ${Math.max(1, Math.round(((n - 1) * SAMPLE_MS) / 60000))} min of this session`;

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  latestByPole,
  poleStateMap,
  forecastByPole,
  telemetryHistory,
  alerts,
  unresolvedCount,
  selectedPoleId,
  onSelectPole,
  wsConnected,
  serialConnected,
  mqttConnected,
  simulated = false,
  onViewAlerts,
  onViewMap
}) => {
  const thresholds = useSiteThresholds();
  const databaseOk = useDatabaseConnected();

  const conditions = useMemo(() => {
    const out = {} as Record<PoleId, PoleConditionInfo>;
    for (const id of POLE_IDS) {
      out[id] = classifyPole(id, latestByPole[id], poleStateMap[id], forecastByPole[id], thresholds[id] ?? null);
    }
    return out;
  }, [latestByPole, poleStateMap, forecastByPole, thresholds]);

  const list = POLE_IDS.map((id) => conditions[id]);
  const online = list.filter((c) => c.condition !== 'offline').length;
  const normal = list.filter((c) => c.condition === 'normal').length;
  const attention = list.filter((c) => c.condition === 'warning' || c.condition === 'critical').length;
  const depths = list.map((c) => c.depthCm).filter((d): d is number => d !== null);
  const avgDepth = depths.length ? depths.reduce((a, b) => a + b, 0) / depths.length : null;
  const healthPct = Math.round((normal / POLE_IDS.length) * 100);

  const onlineSamples = useRollingSample(online, SAMPLE_MS);
  const alertSamples = useRollingSample(unresolvedCount, SAMPLE_MS);
  const depthSamples = useRollingSample(avgDepth, SAMPLE_MS);
  const healthSamples = useRollingSample(healthPct, SAMPLE_MS);

  const linked = simulated || serialConnected || mqttConnected;
  const sensorsOk = linked && online > 0;
  const sensorsDetail = !linked
    ? 'No serial or MQTT link'
    : `${online}/${POLE_IDS.length} poles reporting${simulated ? ' (simulated)' : ''}`;

  const delta = (samples: number[], opts: { goodWhenUp?: boolean; format?: (v: number) => string } = {}) => {
    const v = windowDelta(samples);
    return v === null ? null : { value: Number(v.toFixed(2)), title: deltaTitle(samples.length), ...opts };
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Anything that needs action comes before the summary figures */}
      <RealtimeIncidentsBanner
        latestPole1={latestByPole[1]}
        latestPole2={latestByPole[2]}
        latestPole3={latestByPole[3]}
        poleStateMap={poleStateMap}
        thresholds={thresholds}
        onJumpToPole={onSelectPole}
      />

      <div className="nk-kpi-row">
        <KpiCard
          label="Monitored Poles"
          value={POLE_IDS.length}
          icon={<Waves size={30} color={colors.blue} />}
          iconBg={colors.blueSoft}
          delta={delta(onlineSamples)}
          note={`${online} online`}
          spark={onlineSamples}
          sparkColor={colors.blue}
        />
        <KpiCard
          label="Active Alerts"
          value={unresolvedCount}
          icon={<TriangleAlert size={30} color={colors.critical} />}
          iconBg={colors.criticalSoft}
          delta={delta(alertSamples, { goodWhenUp: false })}
          spark={alertSamples}
          sparkColor={colors.critical}
          tint="#fff0f3"
        />
        <KpiCard
          label="Avg Water Depth"
          value={avgDepth === null ? '—' : avgDepth.toFixed(1)}
          unit={avgDepth === null ? undefined : 'cm'}
          icon={<Droplet size={30} color={colors.teal} />}
          iconBg="#e0f7f4"
          delta={avgDepth === null ? null : delta(depthSamples, { goodWhenUp: false, format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}` })}
          note={avgDepth === null ? 'No depth readings' : undefined}
          spark={depthSamples}
          sparkColor={colors.teal}
        />
        <KpiCard
          label="System Health"
          value={`${healthPct}%`}
          icon={<ShieldCheck size={30} color={colors.normal} />}
          iconBg={colors.normalSoft}
          delta={delta(healthSamples, { format: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%` })}
          note={`${normal}/${POLE_IDS.length} normal`}
          spark={healthSamples}
          sparkColor={colors.normal}
          tint="#ecfaef"
        />
      </div>

      <div className="nk-row-main">
        <LiveSensorMapCard conditions={conditions} selectedPoleId={selectedPoleId} onSelectPole={onSelectPole} live={wsConnected && online > 0} />
        <PoleSpotlightCard
          poleId={selectedPoleId}
          info={conditions[selectedPoleId]}
          forecast={forecastByPole[selectedPoleId]}
          thresholdCm={thresholds[selectedPoleId] ?? null}
          onViewDetails={onViewMap}
        />
        <div className="nk-stack">
          <SystemStatusCard sensorsOk={sensorsOk} sensorsDetail={sensorsDetail} databaseOk={databaseOk} streamOk={wsConnected} />
          <SensorHealthCard healthy={normal} warning={attention} offline={POLE_IDS.length - online} />
        </div>
      </div>

      <div className="nk-row-bottom">
        <WaterLevelForecastCard
          poleId={selectedPoleId}
          livePackets={telemetryHistory}
          forecast={forecastByPole[selectedPoleId]}
          hasSensor={latestByPole[selectedPoleId] === null ? selectedPoleId !== 3 : hasDepthSensor(latestByPole[selectedPoleId])}
        />
        <AnalyticsOverviewCard />
      </div>

      <RecentAlertsCard alerts={alerts} onViewAll={onViewAlerts} />
    </div>
  );
};
