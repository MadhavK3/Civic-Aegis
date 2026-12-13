import { useCallback, useEffect, useRef, useState } from 'react';
import type { PoleId, TelemetryPacket } from '../types/telemetry';
import { OFFLINE_AFTER_SEC, VOLTAGE_ALARM_V } from '../constants/hazards';

export type EmergencyKind = 'voltage' | 'tilt';

export interface Emergency {
  key: string;
  poleId: PoleId;
  kind: EmergencyKind;
  /** Last dangerous voltage reading; null for tilt */
  value: number | null;
  acknowledged: boolean;
  signalLost: boolean;
  /** When the pole started reporting safe again, in epoch seconds */
  safeSince: number | null;
}

export type Emergencies = Record<string, Emergency>;

/** A pole must report safe for this long before its emergency is cleared. */
export const CLEAR_HOLD_SEC = 30;

/** true = dangerous, false = safe, null = the packet says nothing about this hazard */
const readHazard = (pkt: TelemetryPacket, kind: EmergencyKind): boolean | null => {
  if (kind === 'tilt') return typeof pkt.is_upright === 'boolean' ? !pkt.is_upright : null;
  return typeof pkt.voltage === 'number' ? pkt.voltage > VOLTAGE_ALARM_V : null;
};

/**
 * Latches emergencies so that silence never clears one: a pole that goes quiet
 * during a hazard is at least as worrying as one still reporting it.
 */
export function reduceEmergencies(prev: Emergencies, packets: (TelemetryPacket | null)[], nowSec: number): Emergencies {
  const next: Emergencies = { ...prev };
  packets.forEach((pkt, index) => {
    const poleId = (index + 1) as PoleId;
    const fresh = pkt !== null && nowSec - pkt.timestamp <= OFFLINE_AFTER_SEC;

    for (const kind of ['voltage', 'tilt'] as const) {
      const key = `${poleId}:${kind}`;
      const current = next[key];
      const hazard = fresh ? readHazard(pkt, kind) : null;

      if (hazard === true) {
        next[key] = {
          key,
          poleId,
          kind,
          value: kind === 'voltage' ? (pkt!.voltage as number) : null,
          acknowledged: current?.acknowledged ?? false,
          signalLost: false,
          safeSince: null
        };
      } else if (current && hazard === false) {
        const safeSince = current.safeSince ?? nowSec;
        if (nowSec - safeSince >= CLEAR_HOLD_SEC) delete next[key];
        else next[key] = { ...current, signalLost: false, safeSince };
      } else if (current) {
        next[key] = { ...current, signalLost: !fresh, safeSince: null };
      }
    }
  });
  return next;
}

export function useEmergencyAlarm(
  latestPole1: TelemetryPacket | null,
  latestPole2: TelemetryPacket | null,
  latestPole3: TelemetryPacket | null,
  streamSource: string | null
) {
  const [entries, setEntries] = useState<Emergencies>({});
  const packets = useRef<(TelemetryPacket | null)[]>([]);

  // Readings from one stream say nothing about another
  useEffect(() => {
    setEntries({});
  }, [streamSource]);

  useEffect(() => {
    packets.current = [latestPole1, latestPole2, latestPole3];
    setEntries((prev) => reduceEmergencies(prev, packets.current, Date.now() / 1000));
  }, [latestPole1, latestPole2, latestPole3]);

  // Signal loss and the clear delay advance even when no packets arrive
  useEffect(() => {
    const timer = window.setInterval(() => {
      setEntries((prev) => reduceEmergencies(prev, packets.current, Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const acknowledge = useCallback(() => {
    setEntries((prev) => Object.fromEntries(Object.entries(prev).map(([k, e]) => [k, { ...e, acknowledged: true }])));
  }, []);

  const reset = useCallback(() => setEntries({}), []);

  const emergencies = Object.values(entries);
  return {
    emergencies,
    unacknowledged: emergencies.filter((e) => !e.acknowledged),
    acknowledge,
    reset
  };
}
