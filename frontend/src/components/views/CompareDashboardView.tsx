import React, { useState, useMemo } from 'react';
import {
  Zap,
  Waves,
  Compass,
  Activity
} from 'lucide-react';
import type { PoleId, TelemetryPacket, TimeRangeOption, PoleState } from '../../types/telemetry';
import { CompareChartCard } from '../charts/CompareChartCard';
import { CompareControlsBar } from '../compare/CompareControlsBar';
import { CompareNodeSummaryCard } from '../compare/CompareNodeSummaryCard';
import { CompareMatrixTable, type ComparisonMetricRow } from '../compare/CompareMatrixTable';

interface CompareDashboardViewProps {
  latestPole1: TelemetryPacket | null;
  latestPole2: TelemetryPacket | null;
  latestPole3: TelemetryPacket | null;
  telemetryHistory: TelemetryPacket[];
  historicalData: TelemetryPacket[];
  timeRange: TimeRangeOption;
  onTimeRangeChange: (range: TimeRangeOption) => void;
  poleStateMap: Record<PoleId, PoleState>;
}

const POLE_INFO: Record<PoleId, { name: string; role: string; sensors: string }> = {
  1: {
    name: 'Submersion & Leakage Sensing',
    role: 'Leaf Sensor Node',
    sensors: 'ZMPT101B AC Voltage | HC-SR04 Ultrasonic Depth | SW-520D Tilt'
  },
  2: {
    name: 'Grid & Power Monitoring',
    role: 'Leaf Sensor Node',
    sensors: 'PZEM-004T Meter (Voltage, Current, Power) | HC-SR04 Depth | SW-520D Tilt'
  },
  3: {
    name: 'Gateway Hub & IMU Tilt',
    role: 'Gateway Master Node',
    sensors: 'MPU6050 6-Axis IMU | Mesh Gateway'
  }
};

export const CompareDashboardView: React.FC<CompareDashboardViewProps> = ({
  latestPole1,
  latestPole2,
  latestPole3,
  telemetryHistory,
  historicalData,
  timeRange,
  onTimeRangeChange,
  poleStateMap
}) => {

  const [poleA, setPoleA] = useState<PoleId>(1);
  const [poleB, setPoleB] = useState<PoleId>(2);

  const handleSwapPoles = () => {
    const temp = poleA;
    setPoleA(poleB);
    setPoleB(temp);
  };

  const getLatest = (id: PoleId): TelemetryPacket | null => {
    if (id === 1) return latestPole1;
    if (id === 2) return latestPole2;
    if (id === 3) return latestPole3;
    return null;
  };

  const latestA = getLatest(poleA);
  const latestB = getLatest(poleB);
  const stateA = poleStateMap[poleA];
  const stateB = poleStateMap[poleB];

  // Merge history streams for poleA and poleB
  const comparisonTimeSeries = useMemo(() => {
    const rawDataSource = timeRange === 'realtime' ? telemetryHistory : historicalData;
    const historyA = rawDataSource.filter((p) => p.pole_id === poleA);
    const historyB = rawDataSource.filter((p) => p.pole_id === poleB);

    const allTimestamps = Array.from(
      new Set([...historyA.map((p) => p.timestamp), ...historyB.map((p) => p.timestamp)])
    ).sort((a, b) => a - b).slice(-40);

    const mapA = new Map(historyA.map((p) => [p.timestamp, p]));
    const mapB = new Map(historyB.map((p) => [p.timestamp, p]));

    const buildMetricPoints = (key: keyof TelemetryPacket) =>
      allTimestamps.map((ts) => {
        const pA = mapA.get(ts);
        const pB = mapB.get(ts);
        const d = new Date(ts * 1000);
        return {
          timestamp: ts,
          timeLabel: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          valA: pA && pA[key] !== undefined && pA[key] !== null ? (pA[key] as number) : null,
          valB: pB && pB[key] !== undefined && pB[key] !== null ? (pB[key] as number) : null
        };
      });

    return {
      voltage: buildMetricPoints('voltage'),
      current: buildMetricPoints('current_ma'),
      waterDepth: buildMetricPoints('water_depth'),
      tiltAngle: buildMetricPoints('tilt_angle'),
      anomalyScore: buildMetricPoints('anomaly_score')
    };
  }, [poleA, poleB, timeRange, telemetryHistory, historicalData]);

  // Metric Comparison Table Rows
  const comparisonMetrics: ComparisonMetricRow[] = [
    {
      label: 'AC Voltage',
      key: 'voltage',
      unit: 'V',
      valA: latestA?.voltage,
      valB: latestB?.voltage,
      icon: Zap,
      isHazardA: poleA === 1
        ? (latestA?.voltage !== null && latestA?.voltage !== undefined && latestA.voltage > 5.0)
        : (poleA === 2 && latestA?.voltage !== null && latestA?.voltage !== undefined && latestA.voltage > 260.0),
      isHazardB: poleB === 1
        ? (latestB?.voltage !== null && latestB?.voltage !== undefined && latestB.voltage > 5.0)
        : (poleB === 2 && latestB?.voltage !== null && latestB?.voltage !== undefined && latestB.voltage > 260.0)
    },
    {
      label: 'Electric Current',
      key: 'current_ma',
      unit: 'A',
      valA: latestA?.current_ma,
      valB: latestB?.current_ma,
      icon: Zap,
      isHazardA: false,
      isHazardB: false
    },
    {
      label: 'Water Submersion Depth',
      key: 'water_depth',
      unit: 'cm',
      valA: latestA?.water_depth,
      valB: latestB?.water_depth,
      icon: Waves,
      isHazardA: false,
      isHazardB: false
    },
    {
      label: 'Tilt Angle (IMU)',
      key: 'tilt_angle',
      unit: '°',
      valA: latestA?.tilt_angle,
      valB: latestB?.tilt_angle,
      icon: Compass,
      isHazardA: !!(latestA?.tilt_angle && latestA.tilt_angle >= 15.0),
      isHazardB: !!(latestB?.tilt_angle && latestB.tilt_angle >= 15.0)
    },
    {
      label: 'ML Anomaly Score',
      key: 'anomaly_score',
      unit: '',
      valA: latestA?.anomaly_score,
      valB: latestB?.anomaly_score,
      icon: Activity,
      isHazardA: Boolean(latestA?.is_ml_anomaly),
      isHazardB: Boolean(latestB?.is_ml_anomaly)
    }
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', marginBottom: '32px' }}>
      {/* Top Controls Bar */}
      <CompareControlsBar
        poleA={poleA}
        poleB={poleB}
        onSelectPoleA={setPoleA}
        onSelectPoleB={setPoleB}
        onSwapPoles={handleSwapPoles}
        timeRange={timeRange}
        onTimeRangeChange={onTimeRangeChange}
        poleStateMap={poleStateMap}
      />

      {/* Side-by-Side Node Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
        <CompareNodeSummaryCard
          label="Node A Reference"
          poleId={poleA}
          poleInfo={POLE_INFO[poleA]}
          latest={latestA}
          state={stateA}
          accentColor="#2563eb"
          borderColor="#bfdbfe"
          shadowColor="rgba(37,99,235,0.08)"
        />
        <CompareNodeSummaryCard
          label="Node B Reference"
          poleId={poleB}
          poleInfo={POLE_INFO[poleB]}
          latest={latestB}
          state={stateB}
          accentColor="#ea580c"
          borderColor="#fdba74"
          shadowColor="rgba(234,88,12,0.08)"
        />
      </div>

      {/* Side-by-Side Matrix Comparison Table */}
      <CompareMatrixTable
        poleA={poleA}
        poleB={poleB}
        metrics={comparisonMetrics}
      />

      {/* Comparative Graphs Grid (Dual lines for Pole A & Pole B) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ fontSize: '16px', fontWeight: '700', color: '#0f172a', margin: 0 }}>
            Synchronized Comparison Curves
          </h3>
          <span style={{ fontSize: '12px', color: '#64748b' }}>
            Blue Solid: Pole {poleA} • Orange Dashed: Pole {poleB}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 540px), 1fr))',
            gap: '20px'
          }}
        >
          <CompareChartCard
            title="AC Voltage Comparison"
            metricKey="voltage"
            unit="V"
            poleAId={poleA}
            poleBId={poleB}
            poleAName={POLE_INFO[poleA].name}
            poleBName={POLE_INFO[poleB].name}
            colorA="#2563eb"
            colorB="#ea580c"
            timeRange={timeRange}
            data={comparisonTimeSeries.voltage}
            latestValA={latestA?.voltage ?? null}
            latestValB={latestB?.voltage ?? null}
          />
          <CompareChartCard
            title="Electric Current Comparison"
            metricKey="current_ma"
            unit="A"
            poleAId={poleA}
            poleBId={poleB}
            poleAName={POLE_INFO[poleA].name}
            poleBName={POLE_INFO[poleB].name}
            colorA="#2563eb"
            colorB="#ea580c"
            timeRange={timeRange}
            data={comparisonTimeSeries.current}
            latestValA={latestA?.current_ma ?? null}
            latestValB={latestB?.current_ma ?? null}
          />
          <CompareChartCard
            title="Water Submersion Depth Comparison"
            metricKey="water_depth"
            unit="cm"
            poleAId={poleA}
            poleBId={poleB}
            poleAName={POLE_INFO[poleA].name}
            poleBName={POLE_INFO[poleB].name}
            colorA="#2563eb"
            colorB="#ea580c"
            timeRange={timeRange}
            data={comparisonTimeSeries.waterDepth}
            latestValA={latestA?.water_depth ?? null}
            latestValB={latestB?.water_depth ?? null}
          />
          <CompareChartCard
            title="IMU Tilt Deviation Comparison"
            metricKey="tilt_angle"
            unit="°"
            poleAId={poleA}
            poleBId={poleB}
            poleAName={POLE_INFO[poleA].name}
            poleBName={POLE_INFO[poleB].name}
            colorA="#2563eb"
            colorB="#ea580c"
            timeRange={timeRange}
            data={comparisonTimeSeries.tiltAngle}
            latestValA={latestA?.tilt_angle ?? null}
            latestValB={latestB?.tilt_angle ?? null}
          />
          <CompareChartCard
            title="Isolation Forest Anomaly Comparison"
            metricKey="anomaly_score"
            unit=""
            poleAId={poleA}
            poleBId={poleB}
            poleAName={POLE_INFO[poleA].name}
            poleBName={POLE_INFO[poleB].name}
            colorA="#2563eb"
            colorB="#ea580c"
            timeRange={timeRange}
            data={comparisonTimeSeries.anomalyScore}
            latestValA={latestA?.anomaly_score ?? null}
            latestValB={latestB?.anomaly_score ?? null}
          />
        </div>
      </div>
    </div>
  );
};
