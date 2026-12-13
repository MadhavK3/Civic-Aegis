import { useState, useEffect } from 'react';
import type { TelemetryPacket, PoleState } from '../types/telemetry';
import { OFFLINE_AFTER_SEC, VOLTAGE_ALARM_V } from '../constants/hazards';
import { isTilted } from '../utils/tilt';

export type LatestByNode = Record<number, TelemetryPacket | null>;

export const OFFLINE_STATE: PoleState = { isDown: false, isOffline: true, secondsSince: null };

export function useHazardDetection(latestByNode: LatestByNode, uids: number[]) {
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(() => Date.now() / 1000);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTimeSec(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, []);

  const poleStateMap: Record<number, PoleState> = {};
  for (const id of uids) {
    const pkt = latestByNode[id];
    if (!pkt) {
      poleStateMap[id] = OFFLINE_STATE;
      continue;
    }
    const secondsSince = Math.max(0, Math.round(currentTimeSec - pkt.timestamp));
    poleStateMap[id] = { isDown: isTilted(pkt), isOffline: secondsSince > OFFLINE_AFTER_SEC, secondsSince };
  }

  const reporting = uids.filter((id) => !poleStateMap[id].isOffline);
  const downPoles = uids.filter((id) => poleStateMap[id].isDown);
  const offlinePoles = uids.filter((id) => poleStateMap[id].isOffline);
  const voltageHazardPoles = reporting.filter((id) => (latestByNode[id]?.voltage ?? 0) > VOLTAGE_ALARM_V);
  const mlAnomalyPoles = reporting.filter((id) => latestByNode[id]?.is_ml_anomaly === true);

  return {
    poleStateMap,
    downPoles,
    offlinePoles,
    voltageHazardPoles,
    isVoltageEmergency: voltageHazardPoles.length > 0,
    mlAnomalyPoles
  };
}
