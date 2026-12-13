/** Turns the backend's versioned telemetry document into the shape the views use. */
import type { SensorPoint, TelemetryPacket, WebSocketFloodForecast } from '../types/telemetry';

export interface WireReading {
  value: number | boolean | null;
  unit: string | null;
  status: 'CONNECTED' | 'NOT_CONNECTED';
}

export interface WireTelemetry {
  schema_version: number;
  type: 'telemetry';
  node: { id: number; uid: number; name: string; network: number; role: string; hardware_id: string | null };
  sequence: number;
  recorded_at: string;
  stored_at?: string | null;
  source: string;
  status: string;
  sensors: Record<string, WireReading>;
  analysis: { anomaly_score: number | null; is_anomaly: boolean; electrocution_risk_index?: number | null };
  forecast?: WebSocketFloodForecast;
}

export const isTelemetry = (message: unknown): message is WireTelemetry =>
  typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'telemetry';

export function fromWire(doc: WireTelemetry): TelemetryPacket {
  const read = (name: string): number | null => {
    const value = doc.sensors[name]?.value;
    return typeof value === 'number' ? value : null;
  };
  const tiltedValue = doc.sensors.tilted?.value;
  const upright = typeof tiltedValue === 'boolean' ? !tiltedValue : null;

  const sensors: Record<string, SensorPoint> = {};
  for (const [name, reading] of Object.entries(doc.sensors)) {
    if (name === 'tilted') continue;
    sensors[name] = { val: read(name), status: reading.status, unit: reading.unit ?? '' };
  }
  sensors.tilt = {
    val: upright === null ? null : upright ? 1 : 0,
    status: doc.sensors.tilted?.status ?? 'NOT_CONNECTED',
    is_upright: upright
  };

  return {
    seq: doc.sequence,
    timestamp: Date.parse(doc.recorded_at) / 1000,
    created_at: doc.stored_at ?? null,
    pole_id: doc.node.uid,
    mesh_node_id: doc.node.hardware_id,
    is_upright: upright,
    tilt_angle: read('tilt_angle'),
    pitch: read('pitch'),
    roll: read('roll'),
    water_depth: read('water_depth'),
    voltage: read('voltage'),
    current_a: read('current'),
    power: read('power'),
    energy: read('energy'),
    frequency: read('frequency'),
    pf: read('power_factor'),
    accel_x: read('accel_x'),
    accel_y: read('accel_y'),
    accel_z: read('accel_z'),
    gyro_x: read('gyro_x'),
    gyro_y: read('gyro_y'),
    gyro_z: read('gyro_z'),
    anomaly_score: doc.analysis.anomaly_score,
    is_ml_anomaly: doc.analysis.is_anomaly,
    electrocution_risk_index: doc.analysis.electrocution_risk_index ?? undefined,
    flood_forecast: doc.forecast,
    sensors,
    status: doc.status,
    source: doc.source
  };
}

/** Accepts a REST `data` array and drops anything that is not a telemetry document. */
export const fromWireList = (rows: unknown): TelemetryPacket[] =>
  Array.isArray(rows) ? rows.filter(isTelemetry).map(fromWire) : [];
