import type { TelemetryPacket } from '../types/telemetry';
import { TILT_ALARM_DEG } from '../constants/hazards';

/**
 * A node may report a tilt switch (tilted or not), a tilt angle, both or neither.
 * null means it reports neither, which is not the same as upright.
 */
export function readTilt(pkt: TelemetryPacket | null | undefined): boolean | null {
  if (!pkt) return null;
  const angle = typeof pkt.tilt_angle === 'number' ? pkt.tilt_angle : null;
  const upright = typeof pkt.is_upright === 'boolean' ? pkt.is_upright : null;
  if (upright === false || (angle !== null && angle >= TILT_ALARM_DEG)) return true;
  return upright === null && angle === null ? null : false;
}

export const isTilted = (pkt: TelemetryPacket | null | undefined): boolean => readTilt(pkt) === true;

export const tiltSwitchText = (pkt: TelemetryPacket | null): string =>
  typeof pkt?.is_upright === 'boolean' ? (pkt.is_upright ? 'Upright' : 'Tilted') : 'Not Connected';

export const tiltAngleText = (pkt: TelemetryPacket | null): string =>
  typeof pkt?.tilt_angle === 'number' ? `${pkt.tilt_angle.toFixed(1)}°` : 'Not Connected';
