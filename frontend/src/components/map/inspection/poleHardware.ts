import type { TelemetryPacket } from '../../../types/telemetry';
import type { NodeInfo, SensorKind } from '../../../state/nodes';

/** What is fitted on a node, taken from the sensors ticked for it in Site Setup. */
export type ModuleKind = 'mcu' | 'ultrasonic' | 'voltage' | 'meter' | 'tilt' | 'imu' | 'usb';

export interface HardwareModule {
  id: string;
  kind: ModuleKind;
  part: string;
  purpose: string;
  /** Telemetry sensors (unified schema keys) that prove this module is working. Empty: not carried in dashboard telemetry. */
  sensorKeys: string[];
}

export type ModuleState = 'live' | 'stale' | 'not_connected' | 'not_reported' | 'no_data';

const MCU = (purpose: string): HardwareModule => ({
  id: 'esp32',
  kind: 'mcu',
  part: 'ESP32-WROOM-32',
  purpose,
  sensorKeys: []
});

const SENSOR_MODULES: Record<SensorKind, HardwareModule> = {
  water_depth: { id: 'hcsr04', kind: 'ultrasonic', part: 'JSN-SR04T', purpose: 'Water depth (ultrasonic)', sensorKeys: ['water_depth'] },
  voltage: { id: 'zmpt101b', kind: 'voltage', part: 'ZMPT101B', purpose: 'Voltage in the water', sensorKeys: ['voltage'] },
  power_meter: { id: 'pzem', kind: 'meter', part: 'PZEM-004T', purpose: 'Voltage, current and power', sensorKeys: ['voltage', 'current', 'power'] },
  tilt_switch: { id: 'sw520d', kind: 'tilt', part: 'SW-520D', purpose: 'Tilt switch', sensorKeys: ['tilt'] },
  tilt_angle: { id: 'mpu6050', kind: 'imu', part: 'MPU6050', purpose: 'Angle of inclination', sensorKeys: ['accel_x', 'accel_y', 'accel_z', 'tilt_angle'] }
};

export const hardwareFor = (node: Pick<NodeInfo, 'role' | 'sensors'> | undefined): HardwareModule[] => {
  if (!node) return [MCU('painlessMesh node')];
  // The power meter already measures voltage, so it replaces the separate voltage sensor
  const fitted = node.sensors.filter((s) => !(s === 'voltage' && node.sensors.includes('power_meter')));
  const gateway = node.role === 'gateway';
  return [
    MCU(gateway ? 'painlessMesh gateway' : 'painlessMesh relay'),
    ...fitted.map((s) => SENSOR_MODULES[s]),
    ...(gateway ? [{ id: 'usb', kind: 'usb' as const, part: 'USB serial 115200', purpose: 'Link to the backend computer', sensorKeys: [] }] : [])
  ];
};

const sensorLive = (pkt: TelemetryPacket, key: string) => {
  const entry = pkt.sensors?.[key];
  return Boolean(entry && entry.status !== 'NOT_CONNECTED' && (entry.val !== null || entry.is_upright !== undefined));
};

/** Honest state for one module: only "live" when a fresh packet carries a connected reading for it. */
export const moduleState = (mod: HardwareModule, pkt: TelemetryPacket | null, online: boolean): ModuleState => {
  if (mod.kind === 'mcu' || mod.kind === 'usb') {
    if (!pkt) return 'no_data';
    return online ? 'live' : 'stale';
  }
  if (mod.sensorKeys.length === 0) return 'not_reported';
  if (!pkt) return 'no_data';
  if (!mod.sensorKeys.some((k) => sensorLive(pkt, k))) return 'not_connected';
  return online ? 'live' : 'stale';
};

export const MODULE_STATE_LABEL: Record<ModuleState, string> = {
  live: 'Live',
  stale: 'Last value (stale)',
  not_connected: 'Not Connected',
  not_reported: 'Fitted, not in dashboard data',
  no_data: 'No packets received'
};

/** Reading of a numeric schema field, or null when the sensor is absent / not connected. */
export const reading = (pkt: TelemetryPacket | null, key: 'voltage' | 'water_depth' | 'power' | 'current_a' | 'tilt_angle'): number | null => {
  if (!pkt) return null;
  const schemaKey = key === 'current_a' ? 'current' : key;
  const entry = pkt.sensors?.[schemaKey];
  if (entry && entry.status === 'NOT_CONNECTED') return null;
  const v = pkt[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

export const moduleReading = (mod: HardwareModule, pkt: TelemetryPacket | null): string | null => {
  switch (mod.kind) {
    case 'ultrasonic': {
      const v = reading(pkt, 'water_depth');
      return v === null ? null : `${v.toFixed(1)} cm`;
    }
    case 'voltage': {
      const v = reading(pkt, 'voltage');
      return v === null ? null : `${v.toFixed(1)} V`;
    }
    case 'meter': {
      const v = reading(pkt, 'voltage');
      const p = reading(pkt, 'power');
      if (v === null && p === null) return null;
      return [v === null ? null : `${v.toFixed(1)} V`, p === null ? null : `${p.toFixed(1)} W`].filter(Boolean).join(', ');
    }
    case 'tilt':
      if (!pkt || pkt.is_upright === null || pkt.is_upright === undefined) return null;
      return pkt.is_upright ? 'Upright' : 'Tilted';
    case 'imu': {
      const t = reading(pkt, 'tilt_angle');
      return t === null ? null : `${t.toFixed(1)}° tilt`;
    }
    default:
      return null;
  }
};
