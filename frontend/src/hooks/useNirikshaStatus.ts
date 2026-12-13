import { useEffect, useRef, useState } from 'react';
import type { PoleId, PoleState, TelemetryPacket, WebSocketFloodForecast } from '../types/telemetry';
import type { PoleCondition } from '../theme/tokens';

const API_BASE = 'http://127.0.0.1:8000';
export const POLE_IDS: PoleId[] = [1, 2, 3];

// Same limits the backend fusion engine and useHazardDetection apply
const STRAY_VOLTAGE_V = 5.0;
const GRID_OVERVOLTAGE_V = 260.0;
export const RAPID_RISE_CM_PER_MIN = 0.5;

export interface PoleConditionInfo {
  condition: PoleCondition;
  reasons: string[];
  /** Measured water depth, or null when the pole has no connected depth sensor */
  depthCm: number | null;
}

export const hasDepthSensor = (pkt: TelemetryPacket | null): boolean => {
  if (!pkt) return false;
  const entry = pkt.sensors?.water_depth;
  if (entry) return entry.status === 'CONNECTED' && entry.val !== null;
  return pkt.water_depth !== null && pkt.water_depth !== undefined;
};

export function classifyPole(
  poleId: PoleId,
  pkt: TelemetryPacket | null,
  state: PoleState,
  forecast: WebSocketFloodForecast | undefined,
  thresholdCm: number | null
): PoleConditionInfo {
  const depthCm = hasDepthSensor(pkt) ? (pkt?.water_depth ?? null) : null;
  if (!pkt || state.isOffline) {
    return { condition: 'offline', reasons: [pkt ? `No data for ${state.secondsSince ?? '?'} s` : 'No telemetry received'], depthCm: null };
  }

  const critical: string[] = [];
  const warning: string[] = [];
  if (state.isDown) critical.push('Pole tilted / fallen');
  if (poleId === 1 && (pkt.voltage ?? 0) > STRAY_VOLTAGE_V) critical.push(`Stray voltage ${pkt.voltage?.toFixed(1)} V`);
  if (poleId === 2 && (pkt.voltage ?? 0) > GRID_OVERVOLTAGE_V) critical.push(`Grid overvoltage ${pkt.voltage?.toFixed(1)} V`);
  if (depthCm !== null && thresholdCm !== null && depthCm >= thresholdCm) critical.push(`Water at ${depthCm.toFixed(1)} cm ≥ ${thresholdCm} cm limit`);

  if (pkt.is_ml_anomaly) warning.push('ML anomaly');
  if (forecast?.status === 'MODEL_READY') {
    const peak = Math.max(...(['5', '10', '15'] as const).map((h) => forecast.horizons[h] ?? -Infinity));
    if (thresholdCm !== null && Number.isFinite(peak) && peak >= thresholdCm) warning.push(`Forecast reaches ${thresholdCm} cm limit`);
    if ((forecast.rise_rate_cm_per_minute ?? 0) >= RAPID_RISE_CM_PER_MIN) warning.push('Water rising fast');
  }

  if (critical.length) return { condition: 'critical', reasons: critical, depthCm };
  if (warning.length) return { condition: 'warning', reasons: warning, depthCm };
  return { condition: 'normal', reasons: [], depthCm };
}

/** Per-pole site warning thresholds configured through the FloodCast API. */
export function useSiteThresholds(refreshMs = 30000): Record<number, number | null> {
  const [thresholds, setThresholds] = useState<Record<number, number | null>>({});
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/forecast/thresholds`);
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled && json.pole_thresholds_cm) setThresholds(json.pole_thresholds_cm);
      } catch {
        // backend offline: keep the last known thresholds
      }
    };
    load();
    const timer = window.setInterval(load, refreshMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [refreshMs]);
  return thresholds;
}

/** PostgreSQL pool status from the backend; null until the first answer. */
export function useDatabaseConnected(refreshMs = 20000): boolean | null {
  const [connected, setConnected] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/telemetry/db-config`);
        const json = await res.json();
        if (!cancelled) setConnected(Boolean(json.connected));
      } catch {
        if (!cancelled) setConnected(null);
      }
    };
    load();
    const timer = window.setInterval(load, refreshMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [refreshMs]);
  return connected;
}

/**
 * Samples a live value at a fixed interval so KPI cards can draw a trend.
 * Only real observations are kept; null values are skipped.
 */
export function useRollingSample(value: number | null, intervalMs = 15000, maxSamples = 40): number[] {
  const latest = useRef<number | null>(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  const [samples, setSamples] = useState<number[]>([]);
  useEffect(() => {
    const take = () => {
      const v = latest.current;
      if (v === null || !Number.isFinite(v)) return;
      setSamples((prev) => [...prev, v].slice(-maxSamples));
    };
    const first = window.setTimeout(take, 1500);
    const timer = window.setInterval(take, intervalMs);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [intervalMs, maxSamples]);
  return samples;
}
