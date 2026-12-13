import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useHazardDetection } from '../hooks/useHazardDetection';
import type { TelemetryPacket } from '../types/telemetry';

const makePacket = (overrides: Partial<TelemetryPacket>): TelemetryPacket => ({
  seq: 1,
  timestamp: Math.floor(Date.now() / 1000),
  pole_id: 1,
  status: 'NORMAL',
  is_upright: true,
  voltage: 0.5,
  water_depth: 10,
  ...overrides,
});

describe('useHazardDetection', () => {
  it('flags Pole 1 stray voltage, Pole 2 grid overvoltage, tilt, and ML anomalies without false-flagging normal 230V mains', () => {
    const p1 = makePacket({ pole_id: 1, voltage: 8.5, water_depth: 115 });
    const p2 = makePacket({ pole_id: 2, voltage: 230.1, is_upright: false, is_ml_anomaly: true });
    const p3 = makePacket({ pole_id: 3, voltage: null });

    const { result } = renderHook(() => useHazardDetection(p1, p2, p3));

    expect(result.current.isVoltageEmergency).toBe(true);
    expect(result.current.voltageHazardPoles).toEqual([1]);
    expect(result.current.gridOvervoltagePoles).toEqual([]);
    expect(result.current.downPoles).toEqual([2]);
    expect(result.current.mlAnomalyPoles).toEqual([2]);
    expect(result.current.offlinePoles).toEqual([]);
  });

  it('flags Pole 2 PZEM grid overvoltage above 260V', () => {
    const p1 = makePacket({ pole_id: 1, voltage: 0.2 });
    const p2 = makePacket({ pole_id: 2, voltage: 274.5 });
    const { result } = renderHook(() => useHazardDetection(p1, p2, null));

    expect(result.current.isVoltageEmergency).toBe(false);
    expect(result.current.voltageHazardPoles).toEqual([]);
    expect(result.current.gridOvervoltagePoles).toEqual([2]);
  });

  it('marks stale packets (>7s) as offline and excludes them from live hazards', () => {
    const stale = makePacket({
      pole_id: 1,
      timestamp: Math.floor(Date.now() / 1000) - 20,
      voltage: 12.0,
    });

    const { result } = renderHook(() => useHazardDetection(stale, null, null));

    expect(result.current.offlinePoles).toEqual([1, 2, 3]);
    expect(result.current.isVoltageEmergency).toBe(false);
  });
});
