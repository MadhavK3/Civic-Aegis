import React, { useMemo, useState } from 'react';
import type { PoleId, TelemetryPacket, TimeRangeOption, PoleState } from '../../types/telemetry';
import { pairByTime } from '../../utils/telemetrySeries';
import { tiltAngleText, tiltSwitchText } from '../../utils/tilt';
import { nodeTitle, useNodes, type NodeInfo, type SensorKind } from '../../state/nodes';
import { TILT_ALARM_DEG, VOLTAGE_ALARM_V } from '../../constants/hazards';
import { CompareChartCard, type ComparePoint } from '../charts/CompareChartCard';
import { CompareControlsBar } from '../compare/CompareControlsBar';
import { CompareMatrixTable, type ComparisonCell, type ComparisonMetricRow } from '../compare/CompareMatrixTable';
import { EmptyState } from '../ui/primitives';

interface CompareDashboardViewProps {
  latestByNode: Record<number, TelemetryPacket | null>;
  telemetryHistory: TelemetryPacket[];
  historicalData: TelemetryPacket[];
  timeRange: TimeRangeOption;
  onTimeRangeChange: (range: TimeRangeOption) => void;
  poleStateMap: Record<number, PoleState>;
}

type NumericKey = 'water_depth' | 'voltage' | 'current_a' | 'power' | 'tilt_angle' | 'anomaly_score';

interface Metric {
  key: NumericKey;
  label: string;
  unit: string;
  digits: number;
  /** Sensors that provide this reading. None means every node has it. */
  sensors: SensorKind[];
  hazard?: (value: number) => boolean;
}

const METRICS: Metric[] = [
  { key: 'water_depth', label: 'Water depth', unit: 'cm', digits: 1, sensors: ['water_depth'] },
  { key: 'voltage', label: 'Voltage', unit: 'V', digits: 2, sensors: ['voltage', 'power_meter'], hazard: (v) => v > VOLTAGE_ALARM_V },
  { key: 'current_a', label: 'Current', unit: 'A', digits: 3, sensors: ['power_meter'] },
  { key: 'power', label: 'Power', unit: 'W', digits: 1, sensors: ['power_meter'] },
  { key: 'tilt_angle', label: 'Tilt angle', unit: '°', digits: 1, sensors: ['tilt_angle'], hazard: (v) => v >= TILT_ALARM_DEG },
  { key: 'anomaly_score', label: 'Anomaly score', unit: '', digits: 3, sensors: [] }
];

const carries = (node: NodeInfo | undefined, sensors: SensorKind[]) =>
  sensors.length === 0 || Boolean(node?.sensors.some((s) => sensors.includes(s)));

const cellFor = (metric: Metric, node: NodeInfo | undefined, pkt: TelemetryPacket | null): ComparisonCell => {
  const value = pkt?.[metric.key];
  if (typeof value !== 'number') return { text: carries(node, metric.sensors) ? 'No data' : 'Not Connected' };
  return {
    text: `${value.toFixed(metric.digits)}${metric.unit === '°' ? '' : ' '}${metric.unit}`.trim(),
    value,
    hazard: metric.hazard?.(value)
  };
};

export const CompareDashboardView: React.FC<CompareDashboardViewProps> = ({
  latestByNode,
  telemetryHistory,
  historicalData,
  timeRange,
  onTimeRangeChange,
  poleStateMap
}) => {
  const nodes = useNodes();
  const [pickedA, setPickedA] = useState<PoleId | null>(null);
  const [pickedB, setPickedB] = useState<PoleId | null>(null);

  const nodeA = nodes.find((n) => n.uid === pickedA) ?? nodes[0];
  const nodeB = nodes.find((n) => n.uid === pickedB) ?? nodes.find((n) => n.uid !== nodeA?.uid) ?? nodes[0];
  const uidA = nodeA?.uid ?? 0;
  const uidB = nodeB?.uid ?? 0;

  const series = useMemo(() => {
    const live = timeRange === 'realtime';
    // Live packets arrive a second or two apart; history is already bucketed
    const paired = pairByTime(live ? telemetryHistory : historicalData, uidA, uidB, live ? 5 : 1);
    const samples = live ? paired.slice(-40) : paired;
    const format: Intl.DateTimeFormatOptions = live
      ? { hour: '2-digit', minute: '2-digit', second: '2-digit' }
      : { hour: '2-digit', minute: '2-digit' };
    return (key: NumericKey): ComparePoint[] =>
      samples.map(({ timestamp, a, b }) => ({
        timestamp,
        timeLabel: new Date(timestamp * 1000).toLocaleTimeString([], format),
        valA: a?.[key] ?? null,
        valB: b?.[key] ?? null
      }));
  }, [uidA, uidB, timeRange, telemetryHistory, historicalData]);

  if (!nodeA || !nodeB) {
    return <EmptyState title="No nodes to compare" detail="Add nodes in Site Setup first." minHeight={240} />;
  }

  const latestA = latestByNode[uidA] ?? null;
  const latestB = latestByNode[uidB] ?? null;
  const shown = METRICS.filter((m) => carries(nodeA, m.sensors) || carries(nodeB, m.sensors));

  const status = (uid: number): ComparisonCell => {
    const state = poleStateMap[uid];
    return { text: !state || state.isOffline ? 'Offline' : 'Online' };
  };
  const tilt = (pkt: TelemetryPacket | null): ComparisonCell => ({ text: tiltSwitchText(pkt), hazard: pkt?.is_upright === false });
  const angle = (pkt: TelemetryPacket | null): ComparisonCell => ({ text: tiltAngleText(pkt) });

  const rows: ComparisonMetricRow[] = [
    { key: 'status', label: 'Status', unit: '', a: status(uidA), b: status(uidB) },
    { key: 'tilt', label: 'Tilt switch', unit: '', a: tilt(latestA), b: tilt(latestB) },
    ...shown.map((m) => ({ key: m.key, label: m.label, unit: m.unit, a: cellFor(m, nodeA, latestA), b: cellFor(m, nodeB, latestB) }))
  ];
  // Both switch and angle are listed even when neither node has an angle sensor
  if (!shown.some((m) => m.key === 'tilt_angle')) {
    rows.splice(2, 0, { key: 'tilt_angle', label: 'Tilt angle', unit: '°', a: angle(latestA), b: angle(latestB) });
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <CompareControlsBar
        poleA={uidA}
        poleB={uidB}
        onSelectPoleA={setPickedA}
        onSelectPoleB={setPickedB}
        onSwapPoles={() => {
          setPickedA(uidB);
          setPickedB(uidA);
        }}
        timeRange={timeRange}
        onTimeRangeChange={onTimeRangeChange}
        poleStateMap={poleStateMap}
      />

      <CompareMatrixTable titleA={nodeTitle(nodeA)} titleB={nodeTitle(nodeB)} rows={rows} />

      <div className="nk-grid-2">
        {shown.map((m) => (
          <CompareChartCard key={m.key} title={m.label} unit={m.unit} nameA={nodeTitle(nodeA)} nameB={nodeTitle(nodeB)} data={series(m.key)} />
        ))}
      </div>
    </div>
  );
};
