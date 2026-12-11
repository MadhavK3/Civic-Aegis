import type { PoleId } from './telemetry';

export type CardType = 'metric' | 'chart';

export type SensorDomain = 'electrical' | 'environment' | 'motion';

export type MetricKey =
  | 'voltage'
  | 'current_ma'
  | 'power'
  | 'energy'
  | 'frequency'
  | 'pf'
  | 'temperature'
  | 'humidity'
  | 'mpu_temperature'
  | 'is_upright'
  | 'water_depth'
  | 'pitch'
  | 'roll'
  | 'tilt_angle'
  | 'accel_x'
  | 'accel_y'
  | 'accel_z'
  | 'gyro_x'
  | 'gyro_y'
  | 'gyro_z'
  | 'anomaly_score';

export type ChartKey = MetricKey;

export interface DashboardCardConfig {
  id: string;
  type: CardType;
  metricKey?: MetricKey;
  chartKey?: ChartKey;
  poleId: PoleId;
  colSpan: 1 | 2;
  rowSpan: 1 | 2;
}

export interface MetricDefinition {
  key: MetricKey;
  title: string;
  unit: string;
  subtitle: string;
  domain: SensorDomain;
}

export interface ChartDefinition {
  key: ChartKey;
  title: string;
  subtitle: string;
  unit: string;
  strokeColor: string;
  domain: SensorDomain;
}
