import { useState, useEffect } from 'react';
import type { TelemetryPacket, PoleId, PoleState } from '../types/telemetry';

export function useHazardDetection(
  latestPole1: TelemetryPacket | null,
  latestPole2: TelemetryPacket | null,
  latestPole3: TelemetryPacket | null
) {
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(Date.now() / 1000);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTimeSec(Date.now() / 1000);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const getPoleState = (pkt: TelemetryPacket | null): PoleState => {
    if (!pkt) return { isDown: false, isOffline: true, secondsSince: null };
    const secondsSince = Math.max(0, Math.round(currentTimeSec - pkt.timestamp));
    const isOffline = secondsSince > 7;
    const isDown = pkt.is_upright === false;
    return { isDown, isOffline, secondsSince };
  };

  const poleStateMap: Record<PoleId, PoleState> = {
    1: getPoleState(latestPole1),
    2: getPoleState(latestPole2),
    3: getPoleState(latestPole3),
  };

  const getPacket = (id: PoleId) =>
    id === 1 ? latestPole1 : id === 2 ? latestPole2 : latestPole3;

  const downPoles = ([1, 2, 3] as const).filter((id) => poleStateMap[id].isDown);
  const offlinePoles = ([1, 2, 3] as const).filter((id) => poleStateMap[id].isOffline);

  // Pole 1 carries the ZMPT101B stray-voltage probe (>5.0V leakage alert).
  // Pole 2 carries a PZEM-004T mains supply meter (normal line ~110-240V RMS), not a ground leakage probe.
  const voltageHazardPoles = ([1] as const).filter((id) => {
    if (poleStateMap[id].isOffline) return false;
    const pkt = getPacket(id);
    return pkt && pkt.voltage !== null && pkt.voltage !== undefined && pkt.voltage > 5.0;
  });

  const gridOvervoltagePoles = ([2] as const).filter((id) => {
    if (poleStateMap[id].isOffline) return false;
    const pkt = getPacket(id);
    return pkt && pkt.voltage !== null && pkt.voltage !== undefined && pkt.voltage > 260.0;
  });

  const isVoltageEmergency = voltageHazardPoles.length > 0;

  const mlAnomalyPoles = ([1, 2, 3] as const).filter((id) => {
    if (poleStateMap[id].isOffline) return false;
    const pkt = getPacket(id);
    return pkt?.is_ml_anomaly === true;
  });

  return {
    poleStateMap,
    downPoles,
    offlinePoles,
    voltageHazardPoles,
    gridOvervoltagePoles,
    isVoltageEmergency,
    mlAnomalyPoles,
  };
}
