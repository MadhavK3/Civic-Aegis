import React, { useEffect, useMemo, useState } from 'react';
import { LineChart as LineIcon, Droplets } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceDot } from 'recharts';
import type { PoleId, TelemetryPacket, WebSocketFloodForecast } from '../../../types/telemetry';
import { Card, SegmentedControl, EmptyState } from '../../ui/primitives';
import { colors } from '../../../theme/tokens';
import { hasDepthSensor } from '../../../hooks/useNirikshaStatus';

const API_BASE = 'http://127.0.0.1:8000';
type Range = '1h' | '6h' | '24h';
const RANGE_MIN: Record<Range, number> = { '1h': 60, '6h': 360, '24h': 1440 };
const BUCKETS = 48;

interface Point {
  t: number; // minutes relative to now
  observed?: number;
  forecast?: number;
}

interface WaterLevelForecastCardProps {
  poleId: PoleId;
  livePackets: TelemetryPacket[];
  forecast: WebSocketFloodForecast | undefined;
  hasSensor: boolean;
}

const fmtTick = (t: number) => {
  if (Math.abs(t) < 0.5) return 'Now';
  const abs = Math.abs(t);
  const label = abs >= 60 && abs % 60 === 0 ? `${abs / 60}h` : `${Math.round(abs)} min`;
  return `${t > 0 ? '+' : '−'}${label}`;
};

export const WaterLevelForecastCard: React.FC<WaterLevelForecastCardProps> = ({ poleId, livePackets, forecast, hasSensor }) => {
  const [range, setRange] = useState<Range>('1h');
  const [history, setHistory] = useState<Array<{ ts: number; depth: number }>>([]);
  const [loadedAt, setLoadedAt] = useState<number>(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const since = Date.now() / 1000 - RANGE_MIN[range] * 60;
      try {
        const res = await fetch(`${API_BASE}/api/telemetry/series?pole_id=${poleId}&since_timestamp=${since}&points=240`);
        const json = await res.json();
        if (cancelled || !Array.isArray(json.data)) return;
        setHistory(
          (json.data as TelemetryPacket[])
            .filter((p) => hasDepthSensor(p) && typeof p.water_depth === 'number')
            .map((p) => ({ ts: p.timestamp, depth: p.water_depth as number }))
        );
      } catch {
        if (!cancelled) setHistory([]);
      } finally {
        if (!cancelled) setLoadedAt(Date.now());
      }
    };
    load();
    const timer = window.setInterval(load, 60000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [poleId, range]);

  const data = useMemo<Point[]>(() => {
    const now = Date.now() / 1000;
    const span = RANGE_MIN[range] * 60;
    const newestStored = history.length ? history[history.length - 1].ts : 0;
    const live = livePackets
      .filter((p) => p.pole_id === poleId && p.timestamp > newestStored && hasDepthSensor(p) && typeof p.water_depth === 'number')
      .map((p) => ({ ts: p.timestamp, depth: p.water_depth as number }));
    const samples = [...history, ...live].filter((s) => s.ts >= now - span);

    const width = span / BUCKETS;
    const sums = new Map<number, { sum: number; n: number }>();
    for (const s of samples) {
      const idx = Math.min(BUCKETS - 1, Math.floor((s.ts - (now - span)) / width));
      const acc = sums.get(idx) ?? { sum: 0, n: 0 };
      acc.sum += s.depth;
      acc.n += 1;
      sums.set(idx, acc);
    }
    const pts: Point[] = [...sums.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([idx, { sum, n }]) => ({ t: -span / 60 + ((idx + 0.5) * width) / 60, observed: Number((sum / n).toFixed(2)) }));

    if (forecast?.status === 'MODEL_READY' && pts.length) {
      const anchor = pts[pts.length - 1];
      anchor.forecast = anchor.observed;
      (['5', '10', '15'] as const).forEach((h) => {
        const v = forecast.horizons[h];
        if (v !== null) pts.push({ t: Number(h), forecast: v });
      });
    }
    return pts;
    // loadedAt re-anchors "now" when history reloads
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, livePackets, poleId, range, forecast, loadedAt]);

  const spanMin = RANGE_MIN[range];
  const step = spanMin / 4;
  const ticks = [-spanMin, -spanMin + step, -spanMin + 2 * step, -spanMin + 3 * step, 0, 15];
  const tip = data.length && data[data.length - 1].forecast !== undefined && data[data.length - 1].t > 0 ? data[data.length - 1] : null;

  return (
    <Card
      title="Water Level Forecast"
      icon={<LineIcon size={20} />}
      action={<SegmentedControl<Range> ariaLabel="History range" value={range} onChange={setRange} options={[{ value: '1h', label: '1h' }, { value: '6h', label: '6h' }, { value: '24h', label: '24h' }]} />}
    >
      <div style={{ fontSize: '12px', color: colors.textMuted, marginTop: '-8px', marginBottom: '6px' }}>Pole {poleId} · observed average, then FloodCast forecast</div>
      {!hasSensor ? (
        <EmptyState icon={<Droplets size={20} />} title={`Pole ${poleId} has no water-depth sensor`} detail="Select Pole 1 or Pole 2 on the map." minHeight={200} />
      ) : data.length === 0 ? (
        <EmptyState icon={<Droplets size={20} />} title="No water-level readings in this window" detail="The chart fills as telemetry arrives." minHeight={200} />
      ) : (
        <div style={{ flex: 1, minHeight: '210px' }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 30, right: 16, left: -6, bottom: 0 }}>
              <defs>
                <linearGradient id="nk-wl-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={colors.blue} stopOpacity={0.18} />
                  <stop offset="100%" stopColor={colors.blue} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="t" type="number" domain={[-spanMin, 15]} ticks={ticks} tickFormatter={fmtTick} tick={{ fontSize: 11.5, fill: colors.textMuted }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11.5, fill: colors.textMuted }} axisLine={false} tickLine={false} unit=" cm" width={58} />
              <Tooltip
                formatter={(v, name) => [`${Number(v).toFixed(1)} cm`, name === 'forecast' ? 'Forecast' : 'Observed']}
                labelFormatter={(t) => fmtTick(Number(t))}
                contentStyle={{ borderRadius: '10px', border: `1px solid ${colors.border}`, fontSize: '12px' }}
              />
              <Area dataKey="observed" stroke="none" fill="url(#nk-wl-fill)" connectNulls isAnimationActive={false} />
              <Line dataKey="observed" stroke={colors.blue} strokeWidth={2.5} dot={{ r: 2.5, fill: colors.blue }} connectNulls isAnimationActive={false} />
              <Line dataKey="forecast" stroke={colors.blue} strokeWidth={2.5} strokeDasharray="6 5" dot={false} connectNulls isAnimationActive={false} />
              {tip && (
                <ReferenceDot
                  x={tip.t}
                  y={tip.forecast}
                  r={6}
                  fill="#ffffff"
                  stroke={colors.blue}
                  strokeWidth={3}
                  label={({ viewBox }: { viewBox?: { x?: number; y?: number } }) => {
                    const x = viewBox?.x ?? 0;
                    const y = viewBox?.y ?? 0;
                    return (
                      <g transform={`translate(${x - 92} ${y - 44})`}>
                        <rect width="88" height="38" rx="8" fill="#ffffff" stroke={colors.borderStrong} style={{ filter: 'drop-shadow(0 3px 6px rgba(15,45,90,0.12))' }} />
                        <text x="44" y="17" textAnchor="middle" fontSize="13" fontWeight="800" fill={colors.ink}>{`${tip.forecast?.toFixed(1)} cm`}</text>
                        <text x="44" y="31" textAnchor="middle" fontSize="10.5" fill={colors.textMuted}>(+15 min)</text>
                      </g>
                    );
                  }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'center', gap: '18px', fontSize: '12px', color: colors.text, marginTop: '6px' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '18px', height: '3px', borderRadius: '2px', backgroundColor: colors.blue }} /> Current
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '18px', borderTop: `3px dashed ${colors.blue}` }} /> Forecast
        </span>
      </div>
    </Card>
  );
};
