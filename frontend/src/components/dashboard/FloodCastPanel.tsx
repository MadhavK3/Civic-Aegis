import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  TrendingUp,
  AlertTriangle,
  Waves,
  CheckCircle2,
  Clock,
  Sliders,
  Activity,
  Info
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend
} from 'recharts';
import type {
  ForecastStatus,
  PoleForecastApiResponse,
  PoleId,
  TelemetryPacket,
  WebSocketFloodForecast
} from '../../types/telemetry';

export interface FloodCastPanelProps {
  selectedPoleId: PoleId;
  onSelectPole?: (poleId: PoleId) => void;
  wsForecast?: WebSocketFloodForecast | null;
  latestPacket?: TelemetryPacket | null;
  initialForecast?: PoleForecastApiResponse | null;
  initialHistory?: Array<{ bucket_timestamp: number; bucket_iso: string; depth_cm: number; sample_count: number }>;
}

const STATUS_STYLES: Record<ForecastStatus, { label: string; bg: string; color: string; border: string }> = {
  MODEL_READY: {
    label: 'MODEL_READY',
    bg: '#ecfdf5',
    color: '#059669',
    border: '#a7f3d0'
  },
  WARMING_UP: {
    label: 'WARMING_UP',
    bg: '#eff6ff',
    color: '#2563eb',
    border: '#bfdbfe'
  },
  INSUFFICIENT_HISTORY: {
    label: 'INSUFFICIENT_HISTORY',
    bg: '#fffbeb',
    color: '#b45309',
    border: '#fde68a'
  },
  SENSOR_UNAVAILABLE: {
    label: 'SENSOR_UNAVAILABLE',
    bg: '#f1f5f9',
    color: '#475569',
    border: '#d5dfeb'
  },
  OUT_OF_DOMAIN: {
    label: 'OUT_OF_DOMAIN',
    bg: '#fff7ed',
    color: '#ea580c',
    border: '#fdba74'
  },
  MODEL_UNAVAILABLE: {
    label: 'MODEL_UNAVAILABLE',
    bg: '#fef2f2',
    color: '#dc2626',
    border: '#fca5a5'
  }
};

// Poles report every ~2.3-2.7s, so a minute without a new forecast means the link is down.
const STALE_AFTER_MS = 60_000;

export const FloodCastPanel: React.FC<FloodCastPanelProps> = ({
  selectedPoleId,
  onSelectPole,
  wsForecast,
  latestPacket,
  initialForecast = null,
  initialHistory = []
}) => {
  const [apiForecast, setApiForecast] = useState<PoleForecastApiResponse | null>(initialForecast);
  const [observedBuckets, setObservedBuckets] = useState<
    Array<{ bucket_timestamp: number; bucket_iso: string; depth_cm: number; sample_count: number }>
  >(initialHistory);
  const [thresholdInput, setThresholdInput] = useState<string>(
    initialForecast?.site_warning_threshold_cm != null ? String(initialForecast.site_warning_threshold_cm) : ''
  );
  const [savingThreshold, setSavingThreshold] = useState<boolean>(false);
  const [thresholdMsg, setThresholdMsg] = useState<string | null>(null);
  const seededThresholdPole = useRef<PoleId | null>(initialForecast ? selectedPoleId : null);
  const [expiredForecastAt, setExpiredForecastAt] = useState<string | null>(null);

  const fetchForecastData = useCallback(async (poleId: PoleId) => {
    try {
      const [fcRes, histRes] = await Promise.all([
        fetch(`http://127.0.0.1:8000/api/forecast/${poleId}`),
        fetch(`http://127.0.0.1:8000/api/forecast/${poleId}/history?limit=24`)
      ]);
      if (fcRes.ok) {
        const fcJson: PoleForecastApiResponse = await fcRes.json();
        setApiForecast(fcJson);
        // Seed the input once per pole; refetches must not overwrite what the operator is typing
        if (seededThresholdPole.current !== poleId) {
          seededThresholdPole.current = poleId;
          setThresholdInput(
            fcJson.site_warning_threshold_cm != null ? String(fcJson.site_warning_threshold_cm) : ''
          );
        }
      }
      if (histRes.ok) {
        const histJson = await histRes.json();
        if (Array.isArray(histJson.observed_5min_buckets)) {
          setObservedBuckets(histJson.observed_5min_buckets);
        }
      }
    } catch {
      // Backend offline or unavailable; rely on latest WebSocket state if present
    }
  }, []);

  useEffect(() => {
    if (!initialForecast) {
      fetchForecastData(selectedPoleId);
    }
  }, [selectedPoleId, fetchForecastData, initialForecast]);

  useEffect(() => {
    if (wsForecast?.status === 'MODEL_READY' && !initialForecast) {
      fetchForecastData(selectedPoleId);
    }
  }, [wsForecast?.generated_at, wsForecast?.status, selectedPoleId, fetchForecastData, initialForecast]);

  useEffect(() => {
    const generatedAt = wsForecast?.generated_at;
    if (!generatedAt) return;
    const timer = window.setTimeout(() => setExpiredForecastAt(generatedAt), STALE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [wsForecast?.generated_at]);

  const isStale = wsForecast?.generated_at != null && wsForecast.generated_at === expiredForecastAt;

  // A response still cached from the previously selected pole must not be shown for this one
  const poleForecast = apiForecast?.pole_id === selectedPoleId ? apiForecast : null;

  const effectiveStatus: ForecastStatus = isStale
    ? 'INSUFFICIENT_HISTORY'
    : wsForecast?.status ?? poleForecast?.forecast_status ?? 'MODEL_UNAVAILABLE';
  const effectiveCurrentDepth = isStale
    ? null
    : wsForecast
      ? wsForecast.current_depth_cm ?? null
      : poleForecast?.current_depth_cm ?? latestPacket?.water_depth ?? null;
  const effectiveRiseRate = isStale
    ? null
    : wsForecast
      ? wsForecast.rise_rate_cm_per_minute ?? null
      : poleForecast?.rise_rate_cm_per_minute ?? null;
  const effectiveGeneratedAt = wsForecast?.generated_at ?? poleForecast?.generated_at ?? null;
  const effectiveObservedBuckets = isStale
    ? 0
    : wsForecast?.observed_buckets ?? poleForecast?.observed_buckets ?? 0;
  const effectiveRequiredBuckets = wsForecast?.required_buckets ?? poleForecast?.required_buckets ?? 7;
  const effectiveStatusDetail = isStale
    ? 'Telemetry is stale: no new reading for over 60 seconds. Check the gateway link.'
    : wsForecast?.status_detail ||
      poleForecast?.status_detail ||
      'Waiting for FloodCast service telemetry.';
  const effectiveOodReasons = isStale
    ? []
    : wsForecast?.out_of_domain_reasons ?? poleForecast?.out_of_domain_reasons ?? [];
  const effectiveModelVersion = wsForecast?.model_version ?? poleForecast?.model_version ?? 'floodcast-xgb-v2';

  const pred5 = effectiveStatus === 'MODEL_READY'
    ? (wsForecast?.horizons?.['5'] ?? poleForecast?.forecast?.['5_minutes'] ?? null)
    : null;
  const pred10 = effectiveStatus === 'MODEL_READY'
    ? (wsForecast?.horizons?.['10'] ?? poleForecast?.forecast?.['10_minutes'] ?? null)
    : null;
  const pred15 = effectiveStatus === 'MODEL_READY'
    ? (wsForecast?.horizons?.['15'] ?? poleForecast?.forecast?.['15_minutes'] ?? null)
    : null;

  const siteThresholdCm = poleForecast?.site_warning_threshold_cm ?? null;

  // 0 means the measured depth is already at or above the site threshold
  const breachHorizonMinutes = useMemo(() => {
    if (siteThresholdCm == null) return null;
    if (effectiveCurrentDepth != null && effectiveCurrentDepth >= siteThresholdCm) return 0;
    if (effectiveStatus !== 'MODEL_READY') return null;
    if (pred5 != null && pred5 >= siteThresholdCm) return 5;
    if (pred10 != null && pred10 >= siteThresholdCm) return 10;
    if (pred15 != null && pred15 >= siteThresholdCm) return 15;
    return null;
  }, [siteThresholdCm, effectiveCurrentDepth, effectiveStatus, pred5, pred10, pred15]);

  const handleSaveThreshold = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingThreshold(true);
    setThresholdMsg(null);
    const trimmed = thresholdInput.trim();
    const parsedVal = trimmed === '' ? null : Number(trimmed);
    if (parsedVal !== null && (!Number.isFinite(parsedVal) || parsedVal <= 0)) {
      setThresholdMsg('Enter a positive depth in cm or leave blank.');
      setSavingThreshold(false);
      return;
    }
    try {
      const res = await fetch('http://127.0.0.1:8000/api/forecast/thresholds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pole_id: selectedPoleId,
          warning_threshold_cm: parsedVal
        })
      });
      if (!res.ok) throw new Error('Failed to save threshold');
      setThresholdMsg(
        parsedVal !== null
          ? `Site threshold calibrated to ${parsedVal.toFixed(1)} cm for Pole ${selectedPoleId}.`
          : `Cleared site threshold for Pole ${selectedPoleId}.`
      );
      await fetchForecastData(selectedPoleId);
    } catch {
      setThresholdMsg('Could not reach backend threshold endpoint.');
    } finally {
      setSavingThreshold(false);
    }
  };

  // Build combined historical (solid) + future forecast (dashed) chart series
  const chartData = useMemo(() => {
    const points: Array<{
      label: string;
      observedDepth: number | null;
      forecastDepth: number | null;
      kind: 'observed' | 'anchor' | 'forecast';
    }> = [];

    const recent = observedBuckets.slice(-12);
    recent.forEach((b, idx) => {
      const d = new Date(b.bucket_timestamp * 1000);
      const timeLabel = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const isLast = idx === recent.length - 1;
      points.push({
        label: timeLabel,
        observedDepth: Number(b.depth_cm.toFixed(2)),
        forecastDepth: isLast && effectiveStatus === 'MODEL_READY' ? Number(b.depth_cm.toFixed(2)) : null,
        kind: isLast ? 'anchor' : 'observed'
      });
    });

    if (effectiveStatus === 'MODEL_READY' && (pred5 != null || pred10 != null || pred15 != null)) {
      if (points.length === 0 && effectiveCurrentDepth != null) {
        points.push({
          label: 'Now',
          observedDepth: Number(effectiveCurrentDepth.toFixed(2)),
          forecastDepth: Number(effectiveCurrentDepth.toFixed(2)),
          kind: 'anchor'
        });
      }
      if (pred5 != null) {
        points.push({ label: '+5m (Fcst)', observedDepth: null, forecastDepth: pred5, kind: 'forecast' });
      }
      if (pred10 != null) {
        points.push({ label: '+10m (Fcst)', observedDepth: null, forecastDepth: pred10, kind: 'forecast' });
      }
      if (pred15 != null) {
        points.push({ label: '+15m (Fcst)', observedDepth: null, forecastDepth: pred15, kind: 'forecast' });
      }
    }

    return points;
  }, [observedBuckets, effectiveStatus, effectiveCurrentDepth, pred5, pred10, pred15]);

  const badge = STATUS_STYLES[effectiveStatus] || STATUS_STYLES.MODEL_UNAVAILABLE;

  const formatDepth = (val: number | null) => (val !== null && val !== undefined ? `${val.toFixed(1)} cm` : '—');

  return (
    <section
      aria-label="FLOODCAST Predictive Water-Level Monitoring"
      style={{
        backgroundColor: '#ffffff',
        border: '1px solid #e6edf5',
        borderRadius: '14px',
        padding: '20px 24px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        boxShadow: '0 6px 24px rgba(15, 45, 90, 0.06), 0 1px 2px rgba(15, 45, 90, 0.04)'
      }}
    >
      {/* Header Row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', borderBottom: '1px solid #f1f5f9', paddingBottom: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '34px',
            height: '34px',
            borderRadius: '8px',
            backgroundColor: '#eff6ff',
            border: '1px solid #bfdbfe',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#2563eb'
          }}>
            <TrendingUp style={{ width: '18px', height: '18px' }} />
          </div>
          <div>
            <h2 style={{ fontSize: '15px', fontWeight: '800', color: '#0f172a', margin: 0, letterSpacing: '-0.01em' }}>
              FLOODCAST — Predictive Water-Level Monitoring
            </h2>
            <p style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0 0' }}>
              Single horizon-conditioned XGBoost Regressor ({effectiveModelVersion}) • 5, 10 &amp; 15 min flood escalation horizons
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* Pole Selector inside FloodCast */}
          <div style={{ display: 'inline-flex', backgroundColor: '#f5f8fc', border: '1px solid #e6edf5', borderRadius: '8px', padding: '2px' }}>
            {([1, 2, 3] as PoleId[]).map((pid) => {
              const active = selectedPoleId === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => onSelectPole?.(pid)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '5px',
                    border: 'none',
                    fontSize: '11.5px',
                    fontWeight: active ? '700' : '500',
                    backgroundColor: active ? '#0f2c4f' : 'transparent',
                    color: active ? '#ffffff' : '#475569',
                    cursor: 'pointer'
                  }}
                >
                  Pole {pid}{pid === 3 ? ' (No Depth)' : ''}
                </button>
              );
            })}
          </div>

          <span
            data-testid="floodcast-status-badge"
            style={{
              fontSize: '11px',
              fontWeight: '700',
              padding: '4px 10px',
              borderRadius: '9999px',
              backgroundColor: badge.bg,
              color: badge.color,
              border: `1px solid ${badge.border}`
            }}
          >
            {badge.label}
          </span>
        </div>
      </div>

      {/* Early Flood-Escalation Warning Banner when configured threshold will be exceeded */}
      {breachHorizonMinutes !== null && siteThresholdCm !== null && (
        <div
          role="alert"
          style={{
            backgroundColor: '#fff7ed',
            border: '1px solid #fdba74',
            borderLeft: '5px solid #ea580c',
            borderRadius: '8px',
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px'
          }}
        >
          <AlertTriangle style={{ width: '20px', height: '20px', color: '#ea580c', flexShrink: 0, marginTop: '2px' }} />
          <div>
            <div style={{ fontSize: '13px', fontWeight: '800', color: '#ea580c' }}>
              {breachHorizonMinutes === 0
                ? `Flood Threshold Reached — Pole ${selectedPoleId} (measured depth is at or above the ${siteThresholdCm.toFixed(1)} cm site threshold)`
                : `Early Flood-Escalation Warning — Pole ${selectedPoleId} (+${breachHorizonMinutes} min forecast exceeds ${siteThresholdCm.toFixed(1)} cm site threshold)`}
            </div>
            <p style={{ fontSize: '12px', color: '#ea580c', margin: '3px 0 0 0' }}>
              Prioritize preventive electrical inspection/isolation around Pole {selectedPoleId}. Note: predicted rising water does not prove floodwater is electrically energized, and normal electrical sensor readings do not confirm water is safe.
            </p>
          </div>
        </div>
      )}

      {/* Non-ready Status Banner (Warm-up / Missing Sensor / Out-of-Domain / Unavailable) */}
      {effectiveStatus !== 'MODEL_READY' && (
        <div
          data-testid="floodcast-status-notice"
          style={{
            backgroundColor: badge.bg,
            border: `1px solid ${badge.border}`,
            borderRadius: '8px',
            padding: '12px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '12.5px', fontWeight: '700', color: badge.color }}>
              {effectiveStatus === 'WARMING_UP' && `Warming Up (${effectiveObservedBuckets}/${effectiveRequiredBuckets} contiguous 5-min median buckets)`}
              {effectiveStatus === 'INSUFFICIENT_HISTORY' && `Insufficient History (${effectiveObservedBuckets}/${effectiveRequiredBuckets} contiguous 5-min buckets)`}
              {effectiveStatus === 'SENSOR_UNAVAILABLE' && `Water-Depth Sensor Unavailable on Pole ${selectedPoleId}`}
              {effectiveStatus === 'OUT_OF_DOMAIN' && 'Input Outside Validated Training Domain'}
              {effectiveStatus === 'MODEL_UNAVAILABLE' && 'FloodCast Model Unavailable'}
            </span>
            <span style={{ fontSize: '11px', color: '#64748b' }}>
              Data Quality: <strong>{isStale ? 'STALE' : poleForecast?.data_quality || effectiveStatus}</strong>
            </span>
          </div>
          <p style={{ fontSize: '12px', color: '#334155', margin: 0 }}>{effectiveStatusDetail}</p>
          {effectiveOodReasons.length > 0 && (
            <div style={{ fontSize: '11px', color: '#ea580c', marginTop: '2px' }}>
              {effectiveOodReasons.join(' • ')}
            </div>
          )}
        </div>
      )}

      {/* KPI Metrics Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
        <div style={{ padding: '14px', backgroundColor: '#f5f8fc', border: '1px solid #e6edf5', borderRadius: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: '700', color: '#64748b', textTransform: 'uppercase' }}>
            <Waves style={{ width: '14px', height: '14px', color: '#2563eb' }} />
            <span>Current Water Depth</span>
          </div>
          <div style={{ fontSize: '22px', fontWeight: '800', color: '#0f172a', marginTop: '6px' }}>
            {formatDepth(effectiveCurrentDepth)}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
            Measured (HC-SR04)
          </div>
        </div>

        {[
          { label: '+5 Min Forecast', val: pred5 },
          { label: '+10 Min Forecast', val: pred10 },
          { label: '+15 Min Forecast', val: pred15 }
        ].map((item) => {
          const isBreach = siteThresholdCm != null && item.val != null && item.val >= siteThresholdCm;
          return (
            <div
              key={item.label}
              style={{
                padding: '14px',
                backgroundColor: isBreach ? '#fff7ed' : '#ffffff',
                border: `1px solid ${isBreach ? '#fdba74' : '#e6edf5'}`,
                borderRadius: '8px'
              }}
            >
              <div style={{ fontSize: '11px', fontWeight: '700', color: isBreach ? '#ea580c' : '#64748b', textTransform: 'uppercase' }}>
                {item.label}
              </div>
              <div style={{ fontSize: '22px', fontWeight: '800', color: isBreach ? '#ea580c' : '#2563eb', marginTop: '6px' }}>
                {formatDepth(item.val)}
              </div>
              <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                {item.val !== null ? 'XGBoost Prediction' : 'Awaiting readiness'}
              </div>
            </div>
          );
        })}

        <div style={{ padding: '14px', backgroundColor: '#f5f8fc', border: '1px solid #e6edf5', borderRadius: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: '700', color: '#64748b', textTransform: 'uppercase' }}>
            <Activity style={{ width: '14px', height: '14px', color: '#2563eb' }} />
            <span>Observed Rise Rate</span>
          </div>
          <div style={{ fontSize: '20px', fontWeight: '800', color: '#0f172a', marginTop: '6px' }}>
            {effectiveRiseRate !== null && effectiveRiseRate !== undefined
              ? `${effectiveRiseRate >= 0 ? '+' : ''}${effectiveRiseRate.toFixed(2)} cm/min`
              : '—'}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Clock style={{ width: '11px', height: '11px' }} />
            <span>
              {effectiveGeneratedAt
                ? new Date(effectiveGeneratedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                : 'Not generated'}
            </span>
          </div>
        </div>
      </div>

      {/* Observed Trend + Dashed Future Forecast Chart */}
      <div style={{ border: '1px solid #e6edf5', boxShadow: '0 6px 24px rgba(15, 45, 90, 0.06), 0 1px 2px rgba(15, 45, 90, 0.04)', borderRadius: '14px', padding: '14px 16px', backgroundColor: '#ffffff' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
          <span style={{ fontSize: '12.5px', fontWeight: '700', color: '#0f172a' }}>
            Recent 5-Min Median Water Level &amp; +5 / +10 / +15 Min Forecasts
          </span>
          <span style={{ fontSize: '11px', color: '#64748b' }}>
            Solid Cobalt: Observed • Dashed Amber: Predicted Forecast
          </span>
        </div>

        {chartData.length > 0 ? (
          <div style={{ height: '220px', width: '100%' }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 18, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} unit=" cm" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    border: '1px solid #d5dfeb',
                    borderRadius: '8px',
                    fontSize: '12px'
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11.5px' }} />
                {siteThresholdCm != null && (
                  <ReferenceLine
                    y={siteThresholdCm}
                    stroke="#dc2626"
                    strokeDasharray="4 4"
                    label={{ value: `Site Limit (${siteThresholdCm} cm)`, fill: '#dc2626', fontSize: 10, position: 'insideTopRight' }}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="observedDepth"
                  name="Observed Depth (cm)"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#2563eb' }}
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="forecastDepth"
                  name="Predicted Forecast (XGBoost)"
                  stroke="#ea580c"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  dot={{ r: 4.5, fill: '#ffffff', stroke: '#ea580c', strokeWidth: 2 }}
                  connectNulls={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div style={{ height: '140px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: '12px', backgroundColor: '#f5f8fc', borderRadius: '8px' }}>
            {effectiveStatus === 'SENSOR_UNAVAILABLE'
              ? `Pole ${selectedPoleId} has no ultrasonic water-depth sensor fitted.`
              : 'Waiting for 5-minute median observations to plot trend and forecasts.'}
          </div>
        )}
      </div>

      {/* Site-Specific Threshold Calibration & Scientific Disclaimer Footer */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px',
        padding: '10px 14px',
        backgroundColor: '#f5f8fc',
        borderRadius: '8px',
        border: '1px solid #e6edf5'
      }}>
        <form onSubmit={handleSaveThreshold} style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Sliders style={{ width: '14px', height: '14px', color: '#2563eb' }} />
          <label htmlFor={`site-thresh-${selectedPoleId}`} style={{ fontSize: '12px', fontWeight: '600', color: '#334155' }}>
            Pole {selectedPoleId} Site Warning Threshold (cm):
          </label>
          <input
            id={`site-thresh-${selectedPoleId}`}
            type="number"
            step="0.5"
            min="1"
            placeholder="Calibrate locally"
            value={thresholdInput}
            onChange={(e) => setThresholdInput(e.target.value)}
            style={{
              width: '130px',
              padding: '4px 8px',
              borderRadius: '8px',
              border: '1px solid #d5dfeb',
              fontSize: '12px',
              color: '#0f172a',
              backgroundColor: '#ffffff'
            }}
          />
          <button
            type="submit"
            disabled={savingThreshold}
            style={{
              padding: '5px 10px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: '#0f2c4f',
              color: '#ffffff',
              fontSize: '11.5px',
              fontWeight: '600',
              cursor: 'pointer'
            }}
          >
            {savingThreshold ? 'Saving...' : 'Set Threshold'}
          </button>
          {thresholdMsg && (
            <span style={{ fontSize: '11px', color: '#059669', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <CheckCircle2 style={{ width: '12px', height: '12px' }} />
              {thresholdMsg}
            </span>
          )}
        </form>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#64748b' }}>
          <Info style={{ width: '13px', height: '13px', color: '#2563eb', flexShrink: 0 }} />
          <span>
            Trained on NYC FloodNet (DOI 10.5281/zenodo.7245376, CC BY 4.0); requires local site calibration and physical field validation.
          </span>
        </div>
      </div>
    </section>
  );
};
