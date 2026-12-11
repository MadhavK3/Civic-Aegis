export interface SensorPoint {
  val: number | null;
  status: string;
  unit?: string;
  is_upright?: boolean | null;
}

export interface TelemetryPacket {
  seq: number;
  timestamp: number;
  pole_id: number;
  mesh_node_id?: number;
  is_online?: boolean;
  alert_message?: string | null;
  temperature?: number | null;
  humidity?: number | null;
  water_depth?: number | null;
  is_upright?: boolean | null;
  voltage?: number | null;
  current_ma?: number | null;
  power?: number | null;
  energy?: number | null;
  frequency?: number | null;
  pf?: number | null;
  accel_x?: number | null;
  accel_y?: number | null;
  accel_z?: number | null;
  gyro_x?: number | null;
  gyro_y?: number | null;
  gyro_z?: number | null;
  pitch?: number | null;
  roll?: number | null;
  tilt_angle?: number | null;
  mpu_temperature?: number | null;
  electrocution_risk_index?: number;
  anomaly_score?: number | null;
  is_ml_anomaly?: boolean | null;
  sensors?: Record<string, SensorPoint>;
  status: string;
  source?: string;
}

export interface PortInfo {
  device: string;
  description: string;
  hwid: string;
}

export type PoleId = 1 | 2 | 3;

export interface PoleState {
  isDown: boolean;
  isOffline: boolean;
  secondsSince: number | null;
}

export type TimeRangeOption = 'realtime' | '1h' | '6h' | '24h';

export type AlertWorkflowStatus = 'UNRESOLVED' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED';

export interface PersistentAlert {
  id: number;
  pole_id: PoleId;
  alert_type: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  description: string;
  trigger_value: number | null;
  unit: string;
  status: AlertWorkflowStatus;
  assigned_to?: string | null;
  assigned_at?: string | null;
  notes?: string | null;
  triggered_at: string;
  updated_at?: string | null;
  resolved_at?: string | null;
  resolved_by?: string | null;
}
