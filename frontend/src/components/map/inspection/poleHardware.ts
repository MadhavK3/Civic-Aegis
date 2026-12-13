import type { TelemetryPacket } from '../../../types/telemetry';

/**
 * Physical build of each pole, taken from the flashed sketches in firmware/
 * (the .ino files are the source of truth; firmware/README.md still lists gas
 * sensors on Poles 1 and 2 that the sketches do not read).
 */
export type ModuleKind = 'mcu' | 'ultrasonic' | 'voltage' | 'meter' | 'tilt' | 'imu' | 'gas' | 'climate' | 'usb';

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

export const POLE_HARDWARE: Record<number, HardwareModule[]> = {
  1: [
    MCU('painlessMesh 2.4 GHz node · IP65 enclosure'),
    { id: 'hcsr04', kind: 'ultrasonic', part: 'HC-SR04', purpose: 'Water depth (ultrasonic)', sensorKeys: ['water_depth'] },
    { id: 'zmpt101b', kind: 'voltage', part: 'ZMPT101B', purpose: 'AC voltage / leakage', sensorKeys: ['voltage'] },
    { id: 'sw520d', kind: 'tilt', part: 'SW-520D', purpose: 'Tilt switch', sensorKeys: ['tilt'] }
  ],
  2: [
    MCU('painlessMesh 2.4 GHz node · IP65 enclosure'),
    { id: 'pzem', kind: 'meter', part: 'PZEM-004T v3.0', purpose: 'Voltage · current · power', sensorKeys: ['voltage', 'current', 'power'] },
    { id: 'hcsr04', kind: 'ultrasonic', part: 'HC-SR04', purpose: 'Water depth (ultrasonic)', sensorKeys: ['water_depth'] },
    { id: 'sw520d', kind: 'tilt', part: 'SW-520D', purpose: 'Tilt switch', sensorKeys: ['tilt'] }
  ],
  3: [
    MCU('painlessMesh root · gateway sink'),
    { id: 'mpu6050', kind: 'imu', part: 'MPU6050', purpose: '6-axis IMU · tilt angle', sensorKeys: ['accel_x', 'accel_y', 'accel_z', 'tilt_angle'] },
    { id: 'mq135', kind: 'gas', part: 'MQ-135', purpose: 'Air quality (raw ADC)', sensorKeys: [] },
    { id: 'mq7', kind: 'gas', part: 'MQ-7', purpose: 'Carbon monoxide (raw ADC)', sensorKeys: [] },
    { id: 'dht11', kind: 'climate', part: 'DHT11', purpose: 'Temperature · humidity', sensorKeys: [] },
    { id: 'usb', kind: 'usb', part: 'USB UART 115200', purpose: 'Serial bridge to backend host', sensorKeys: [] }
  ]
};

export const hardwareFor = (poleId: number): HardwareModule[] => POLE_HARDWARE[poleId] ?? [MCU('painlessMesh node')];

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
  not_reported: 'Fitted · not in dashboard telemetry',
  no_data: 'No packets received'
};

/** Reading of a numeric schema field, or null when the sensor is absent / not connected. */
export const reading = (pkt: TelemetryPacket | null, key: 'voltage' | 'water_depth' | 'power' | 'current_ma' | 'tilt_angle'): number | null => {
  if (!pkt) return null;
  const schemaKey = key === 'current_ma' ? 'current' : key;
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
      return [v === null ? null : `${v.toFixed(1)} V`, p === null ? null : `${p.toFixed(1)} W`].filter(Boolean).join(' · ');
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
