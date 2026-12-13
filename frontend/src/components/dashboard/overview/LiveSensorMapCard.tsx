import React, { useState } from 'react';
import { MapPin, Layers, Plus, Minus, Navigation, Check, AlertTriangle, WifiOff, CircleAlert } from 'lucide-react';
import type { PoleId } from '../../../types/telemetry';
import { POLE_GEO_CONFIGS } from '../../../constants/mapConfig';
import { CONDITION_STYLE, colors, type PoleCondition } from '../../../theme/tokens';
import type { PoleConditionInfo } from '../../../hooks/useNirikshaStatus';
import { CityBackdrop } from '../../map/CityBackdrop';
import { PoleSelectDropdown } from '../../PoleSelectDropdown';

interface LiveSensorMapCardProps {
  conditions: Record<PoleId, PoleConditionInfo>;
  selectedPoleId: PoleId;
  onSelectPole: (id: PoleId) => void;
  live: boolean;
}

const W = 1000;
const H = 650;

const MarkerIcon: React.FC<{ condition: PoleCondition; x: number; y: number }> = ({ condition, x, y }) => {
  const common = { x: x - 15, y: y - 15, width: 30, height: 30, color: '#ffffff', strokeWidth: 3 };
  if (condition === 'normal') return <Check {...common} />;
  if (condition === 'warning') return <CircleAlert {...common} />;
  if (condition === 'critical') return <AlertTriangle {...common} />;
  return <WifiOff {...common} />;
};

export const LiveSensorMapCard: React.FC<LiveSensorMapCardProps> = ({ conditions, selectedPoleId, onSelectPole, live }) => {
  const [zoom, setZoom] = useState<number>(1);
  const [filter, setFilter] = useState<PoleId | 'all'>('all');
  const [showLinks, setShowLinks] = useState<boolean>(true);

  const poles = Object.values(POLE_GEO_CONFIGS).filter((p) => filter === 'all' || p.id === filter);
  const pos = (id: number) => ({ x: (POLE_GEO_CONFIGS[id].x / 100) * W, y: (POLE_GEO_CONFIGS[id].y / 100) * H });
  const gateway = pos(3);

  const controlBtn: React.CSSProperties = {
    width: '38px',
    height: '38px',
    backgroundColor: '#ffffff',
    color: colors.ink,
    border: 'none',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer'
  };

  return (
    <section className="nk-card" aria-label="Live sensor map" style={{ padding: '18px 18px 16px', display: 'flex', flexDirection: 'column', minHeight: '390px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '14px', flexWrap: 'wrap' }}>
        <h2 style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: 0, fontSize: '17px', fontWeight: 700, color: colors.ink }}>
          <MapPin size={20} fill={colors.ink} color="#ffffff" />
          Live Sensor Map
          <span style={{ padding: '2px 12px', borderRadius: '9999px', fontSize: '12.5px', fontWeight: 600, backgroundColor: live ? '#dcfce7' : colors.offlineSoft, color: live ? '#15803d' : colors.textMuted }}>
            {live ? 'Live' : 'No Data'}
          </span>
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <PoleSelectDropdown<PoleId | 'all'>
            selectedPoleId={filter}
            onSelectPole={setFilter}
            allowAllOption
            allOptionLabel="All Poles"
            showSearch={false}
            size="sm"
            width="140px"
            accentColor={colors.primary}
          />
          <button
            type="button"
            onClick={() => setShowLinks(!showLinks)}
            title={showLinks ? 'Hide mesh links' : 'Show mesh links'}
            aria-pressed={showLinks}
            style={{ ...controlBtn, width: '34px', height: '34px', borderRadius: '8px', border: `1px solid ${colors.border}`, backgroundColor: showLinks ? colors.surfaceAlt : '#ffffff' }}
          >
            <Layers size={17} />
          </button>
        </div>
      </div>

      <div style={{ position: 'relative', flex: 1, minHeight: '300px', borderRadius: '12px', overflow: 'hidden', border: `1px solid ${colors.border}` }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}>
          <g transform={`translate(${W / 2} ${H / 2}) scale(${zoom}) translate(${-W / 2} ${-H / 2})`} style={{ transition: 'transform 0.2s ease-out' }}>
            <CityBackdrop />

            {showLinks &&
              poles
                .filter((p) => p.id !== 3)
                .map((p) => {
                  const a = pos(p.id);
                  const c = conditions[p.id as PoleId].condition;
                  return (
                    <line key={`link-${p.id}`} x1={a.x} y1={a.y} x2={gateway.x} y2={gateway.y} stroke={CONDITION_STYLE[c].color} strokeOpacity="0.7" strokeWidth="2.5" strokeDasharray="7 6" />
                  );
                })}

            {poles.map((p) => {
              const { x, y } = pos(p.id);
              const info = conditions[p.id as PoleId];
              const style = CONDITION_STYLE[info.condition];
              const selected = selectedPoleId === p.id;
              const sub = info.condition === 'offline' ? 'Offline' : info.depthCm !== null ? `${info.depthCm.toFixed(1)} cm` : 'No depth sensor';
              return (
                <g
                  key={p.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Pole ${p.id}: ${style.label}, ${sub}`}
                  onClick={() => onSelectPole(p.id as PoleId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') onSelectPole(p.id as PoleId);
                  }}
                  style={{ cursor: 'pointer', outline: 'none' }}
                >
                  <circle cx={x} cy={y} r="70" fill={style.color} fillOpacity="0.16" />
                  {info.condition === 'critical' && <circle cx={x} cy={y} r="48" fill={style.color} fillOpacity="0.22" className="map-radar-blink" />}
                  <circle cx={x} cy={y} r="32" fill={style.color} stroke="#ffffff" strokeWidth="4" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.25))' }} />
                  <MarkerIcon condition={info.condition} x={x} y={y} />
                  <g transform={`translate(${x} ${y + 44})`}>
                    <rect x="-62" y="0" width="124" height="58" rx="9" fill="#ffffff" stroke={selected ? style.color : 'none'} strokeWidth="2.5" style={{ filter: 'drop-shadow(0 3px 8px rgba(15,45,90,0.18))' }} />
                    <text x="0" y="24" textAnchor="middle" fontSize="19" fontWeight="800" fill={colors.ink}>
                      Pole {p.id}
                    </text>
                    <text x="0" y="46" textAnchor="middle" fontSize={info.depthCm !== null && info.condition !== 'offline' ? 18 : 14} fontWeight="700" fill={info.condition === 'normal' ? colors.normal : style.color}>
                      {sub}
                    </text>
                  </g>
                </g>
              );
            })}
          </g>
        </svg>

        {/* Legend */}
        <div style={{ position: 'absolute', left: '12px', bottom: '12px', backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: '10px', padding: '10px 14px', boxShadow: '0 4px 14px rgba(15,45,90,0.12)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {(['normal', 'warning', 'critical', 'offline'] as PoleCondition[]).map((c) => (
            <span key={c} style={{ display: 'flex', alignItems: 'center', gap: '9px', fontSize: '13px', color: colors.text }}>
              <span style={{ width: '11px', height: '11px', borderRadius: '50%', backgroundColor: CONDITION_STYLE[c].color }} />
              {CONDITION_STYLE[c].label}
            </span>
          ))}
        </div>

        {/* Zoom controls */}
        <div style={{ position: 'absolute', right: '12px', bottom: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ borderRadius: '10px', overflow: 'hidden', boxShadow: '0 4px 14px rgba(15,45,90,0.14)', display: 'flex', flexDirection: 'column' }}>
            <button type="button" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(z + 0.25, 2.5))} style={controlBtn}>
              <Plus size={18} />
            </button>
            <span style={{ height: '1px', backgroundColor: colors.border }} />
            <button type="button" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(z - 0.25, 0.75))} style={controlBtn}>
              <Minus size={18} />
            </button>
          </div>
          <button type="button" aria-label="Reset view" onClick={() => setZoom(1)} style={{ ...controlBtn, borderRadius: '10px', boxShadow: '0 4px 14px rgba(15,45,90,0.14)' }}>
            <Navigation size={17} fill={colors.ink} />
          </button>
        </div>
      </div>
    </section>
  );
};
