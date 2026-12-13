import React, { useEffect, useMemo, useState } from 'react';
import { UtilityPole, ArrowRight, TrendingUp, TrendingDown, MoveRight, AlertTriangle, CircleAlert, CheckCircle2, WifiOff } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, ReferenceDot } from 'recharts';
import type { PoleId, WebSocketFloodForecast } from '../../../types/telemetry';
import { getPoleById } from '../../../constants/polesCatalog';
import { CONDITION_STYLE, colors } from '../../../theme/tokens';
import { RAPID_RISE_CM_PER_MIN, type PoleConditionInfo } from '../../../hooks/useNirikshaStatus';

const API_BASE = 'http://127.0.0.1:8000';

interface PoleSpotlightCardProps {
  poleId: PoleId;
  info: PoleConditionInfo;
  forecast: WebSocketFloodForecast | undefined;
  thresholdCm: number | null;
  onViewDetails: () => void;
}

interface ObservedWindow {
  bucket_timestamp: number;
  depth_cm: number;
}

const STATUS_ICON = {
  normal: CheckCircle2,
  warning: CircleAlert,
  critical: AlertTriangle,
  offline: WifiOff
} as const;

const describeTrend = (rate: number | null | undefined) => {
  if (rate === null || rate === undefined) return { label: 'Unknown', icon: MoveRight, color: colors.textMuted };
  if (rate >= RAPID_RISE_CM_PER_MIN) return { label: 'Rising Fast', icon: TrendingUp, color: colors.critical };
  if (rate >= 0.05) return { label: 'Rising', icon: TrendingUp, color: colors.warning };
  if (rate <= -0.05) return { label: 'Falling', icon: TrendingDown, color: colors.normal };
  return { label: 'Stable', icon: MoveRight, color: colors.normal };
};

/** 270° gauge. Scale = 1.5 × site threshold when configured, otherwise 30 cm. */
const DepthGauge: React.FC<{ value: number | null; scaleMax: number; color: string; caption: string }> = ({ value, scaleMax, color, caption }) => {
  const r = 58;
  const c = 2 * Math.PI * r;
  const arc = c * 0.75;
  const frac = value === null ? 0 : Math.min(Math.max(value / scaleMax, 0), 1);
  return (
    <div style={{ position: 'relative', width: '150px', height: '150px', flexShrink: 0 }}>
      <svg width="150" height="150" viewBox="0 0 150 150" style={{ transform: 'rotate(135deg)' }} aria-hidden="true">
        <circle cx="75" cy="75" r={r} fill="none" stroke="#edf1f6" strokeWidth="12" strokeDasharray={`${arc} ${c}`} strokeLinecap="round" />
        {value !== null && (
          <circle cx="75" cy="75" r={r} fill="none" stroke={color} strokeWidth="12" strokeDasharray={`${arc * frac} ${c}`} strokeLinecap="round" style={{ transition: 'stroke-dasharray 0.4s ease' }} />
        )}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontSize: value === null ? '20px' : '27px', fontWeight: 800, color: colors.ink, letterSpacing: '-0.02em' }}>
          {value === null ? '—' : `${value.toFixed(1)} cm`}
        </span>
        <span style={{ fontSize: '12.5px', color: colors.textMuted, marginTop: '2px' }}>{caption}</span>
      </div>
    </div>
  );
};

export const PoleSpotlightCard: React.FC<PoleSpotlightCardProps> = ({ poleId, info, forecast, thresholdCm, onViewDetails }) => {
  const [observedFor, setObservedFor] = useState<{ poleId: PoleId; windows: ObservedWindow[] } | null>(null);
  const observed = useMemo(() => (observedFor?.poleId === poleId ? observedFor.windows : []), [observedFor, poleId]);
  const pole = getPoleById(poleId);
  const place = pole?.location?.replace(/^Zone \d+\s*-\s*/, '') ?? '';
  const style = CONDITION_STYLE[info.condition];
  const StatusIcon = STATUS_ICON[info.condition];
  const ready = forecast?.status === 'MODEL_READY';
  const trend = describeTrend(ready ? forecast?.rise_rate_cm_per_minute : null);
  const refreshKey = forecast?.generated_at ? Math.floor(Date.parse(forecast.generated_at) / 30000) : 0;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/forecast/${poleId}/history?limit=1`);
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled && Array.isArray(json.observed_5min_buckets)) setObservedFor({ poleId, windows: json.observed_5min_buckets });
      } catch {
        // backend offline
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [poleId, refreshKey]);

  const chartData = useMemo(() => {
    const pts: Array<{ t: number; observed?: number; forecast?: number }> = observed.slice(-3).map((w, idx, arr) => ({
      t: -5 * (arr.length - 1 - idx),
      observed: w.depth_cm
    }));
    if (ready && forecast) {
      const anchor = pts.length ? pts[pts.length - 1] : null;
      if (anchor) anchor.forecast = anchor.observed;
      ([5, 10, 15] as const).forEach((h) => {
        const v = forecast.horizons[String(h) as '5' | '10' | '15'];
        if (v !== null) pts.push({ t: h, forecast: v });
      });
    }
    return pts;
  }, [observed, ready, forecast]);

  const pred15 = ready ? forecast?.horizons['15'] ?? null : null;
  const predictionText =
    info.depthCm === null && info.condition !== 'offline'
      ? 'No depth sensor'
      : !forecast
        ? 'Unavailable'
        : forecast.status === 'MODEL_READY'
          ? pred15 !== null ? `${pred15.toFixed(1)} cm` : 'Unavailable'
          : forecast.status === 'WARMING_UP'
            ? `Warming up (${forecast.observed_buckets ?? 0}/${forecast.required_buckets ?? 7})`
            : forecast.status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (m) => m.toUpperCase());
  const last = chartData.length ? chartData[chartData.length - 1] : null;

  return (
    <section className="nk-card" aria-label={`Pole ${poleId} detail`} style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column' }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '0 0 14px', fontSize: '17px', fontWeight: 700, color: colors.ink, paddingBottom: '12px', borderBottom: `1px solid ${colors.border}` }}>
        <UtilityPole size={21} />
        Pole {poleId}
        {place && <span style={{ fontWeight: 700 }}>– {place}</span>}
      </h2>

      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
        <DepthGauge
          value={info.condition === 'offline' ? null : info.depthCm}
          scaleMax={thresholdCm ? thresholdCm * 1.5 : 30}
          color={style.color}
          caption={info.condition === 'offline' ? 'Offline' : info.depthCm === null ? 'Not Connected' : 'Water Level'}
        />
        <dl style={{ flex: 1, minWidth: '140px', margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', rowGap: '12px', columnGap: '12px', alignItems: 'center', fontSize: '13.5px' }}>
          <dt style={{ color: colors.text }}>Status</dt>
          <dd style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: colors.ink }} title={info.reasons.join(', ') || undefined}>
            <span style={{ width: '26px', height: '26px', borderRadius: '50%', backgroundColor: style.soft, color: style.color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <StatusIcon size={15} />
            </span>
            {style.label}
          </dd>
          <dt style={{ color: colors.text }}>Trend</dt>
          <dd style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: colors.ink }}>
            <trend.icon size={20} color={trend.color} strokeWidth={2.4} />
            {trend.label}
          </dd>
          <dt style={{ gridColumn: '1 / -1', color: colors.text, paddingTop: '8px', borderTop: `1px solid ${colors.border}` }}>Next 15 Min (Predicted)</dt>
          <dd style={{ gridColumn: '1 / -1', margin: '-6px 0 0', fontSize: pred15 !== null ? '21px' : '14px', fontWeight: 800, color: colors.ink }}>{predictionText}</dd>
        </dl>
      </div>

      <div style={{ borderTop: `1px solid ${colors.border}`, marginTop: '14px', paddingTop: '10px', flex: 1, minHeight: '150px', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '18px', fontSize: '12px', color: colors.text, marginBottom: '4px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '18px', height: '3px', borderRadius: '2px', backgroundColor: colors.blue }} /> Observed
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '18px', borderTop: `3px dashed ${colors.blue}` }} /> Forecast
          </span>
        </div>
        {chartData.length >= 2 ? (
          <div style={{ flex: 1, minHeight: '130px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 10, right: 12, left: -22, bottom: 0 }}>
                <CartesianGrid stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="t"
                  type="number"
                  domain={[chartData[0].t, 15]}
                  ticks={[...new Set([chartData[0].t, 0, 5, 10, 15])].filter((t) => t >= chartData[0].t)}
                  tickFormatter={(t: number) => (t === 0 ? 'Now' : t > 0 ? `+${t} min` : `${t} min`)}
                  tick={{ fontSize: 11, fill: colors.textMuted }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis tick={{ fontSize: 11, fill: colors.textMuted }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Line dataKey="observed" stroke={colors.blue} strokeWidth={2.5} dot={{ r: 3, fill: colors.blue }} connectNulls isAnimationActive={false} />
                <Line dataKey="forecast" stroke={colors.blue} strokeWidth={2.5} strokeDasharray="6 5" dot={false} connectNulls isAnimationActive={false} />
                {last?.forecast !== undefined && (
                  <ReferenceDot x={last.t} y={last.forecast} r={5} fill={colors.critical} stroke="#ffffff" strokeWidth={2} />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12.5px', color: colors.textMuted, textAlign: 'center' }}>
            {info.depthCm === null && info.condition !== 'offline' ? 'This pole has no water-depth sensor.' : 'Waiting for 5-minute water-level windows.'}
          </div>
        )}
      </div>

      <button type="button" className="nk-btn" onClick={onViewDetails} style={{ marginTop: '12px', height: '44px', width: '100%' }}>
        View Details <ArrowRight size={17} />
      </button>
    </section>
  );
};
