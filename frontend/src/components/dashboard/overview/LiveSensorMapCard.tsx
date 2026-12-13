import React, { useMemo, useState } from 'react';
import { MapPin, Layers } from 'lucide-react';
import type { PoleId } from '../../../types/telemetry';
import { POLE_GEO_CONFIGS } from '../../../constants/mapConfig';
import { CONDITION_STYLE, colors, type PoleCondition } from '../../../theme/tokens';
import { POLE_IDS, type PoleConditionInfo } from '../../../hooks/useNirikshaStatus';
import { LeafletPoleMap, type PoleMapStatus } from '../../map/LeafletPoleMap';

interface LiveSensorMapCardProps {
  conditions: Record<PoleId, PoleConditionInfo>;
  selectedPoleId: PoleId;
  onSelectPole: (id: PoleId) => void;
  live: boolean;
}

const POLES = Object.values(POLE_GEO_CONFIGS);

export const LiveSensorMapCard: React.FC<LiveSensorMapCardProps> = ({ conditions, selectedPoleId, onSelectPole, live }) => {
  const [showLinks, setShowLinks] = useState<boolean>(true);

  // Keyed on conditions only, so markers are not rebuilt on every packet
  const conditionKey = POLE_IDS.map((id) => conditions[id].condition).join(',');
  const statusByPole = useMemo(() => {
    const out: Record<number, PoleMapStatus> = {};
    conditionKey.split(',').forEach((value, index) => {
      const condition = value as PoleCondition;
      out[POLE_IDS[index]] = {
        online: condition !== 'offline',
        hazard: condition === 'warning' || condition === 'critical' ? CONDITION_STYLE[condition].label : null
      };
    });
    return out;
  }, [conditionKey]);

  return (
    <section className="nk-card" aria-label="Live sensor map" style={{ padding: '18px 18px 16px', display: 'flex', flexDirection: 'column', gap: '12px', minHeight: '440px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
        <h2 style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: 0, fontSize: '17px', fontWeight: 700, color: colors.ink }}>
          <MapPin size={20} fill={colors.ink} color="#ffffff" />
          Live Sensor Map
          <span style={{ padding: '2px 12px', borderRadius: '9999px', fontSize: '12.5px', fontWeight: 600, backgroundColor: live ? '#dcfce7' : colors.offlineSoft, color: live ? '#15803d' : colors.textMuted }}>
            {live ? 'Live' : 'No Data'}
          </span>
        </h2>
        <button
          type="button"
          onClick={() => setShowLinks(!showLinks)}
          title={showLinks ? 'Hide mesh links' : 'Show mesh links'}
          aria-pressed={showLinks}
          style={{ width: '34px', height: '34px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: colors.ink, borderRadius: '8px', border: `1px solid ${colors.border}`, backgroundColor: showLinks ? colors.surfaceAlt : '#ffffff' }}
        >
          <Layers size={17} />
        </button>
      </div>

      <div style={{ position: 'relative', flex: 1, minHeight: '320px', borderRadius: '12px', overflow: 'hidden', border: `1px solid ${colors.border}`, isolation: 'isolate' }}>
        <div style={{ position: 'absolute', inset: 0 }}>
        <LeafletPoleMap
          poles={POLES}
          statusByPole={statusByPole}
          selectedPoleId={selectedPoleId}
          onSelectPole={onSelectPole}
          showMeshLinks={showLinks}
          showCoverage
          showGrid={false}
          compact
        />
        </div>
      </div>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {POLE_IDS.map((id) => {
          const info = conditions[id];
          const style = CONDITION_STYLE[info.condition];
          const detail = info.condition === 'offline' ? 'Offline' : info.depthCm !== null ? `${info.depthCm.toFixed(1)} cm` : 'No sensor';
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectPole(id)}
              aria-pressed={selectedPoleId === id}
              aria-label={`Pole ${id}: ${style.label}, ${detail}`}
              style={{ flex: 1, minWidth: '110px', display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '8px', cursor: 'pointer', backgroundColor: '#ffffff', border: `1.5px solid ${selectedPoleId === id ? style.color : colors.border}` }}
            >
              <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: style.color, flexShrink: 0 }} />
              <span style={{ fontSize: '13px', fontWeight: 700, color: colors.ink }}>Pole {id}</span>
              <span style={{ fontSize: '12px', fontWeight: 600, color: colors.textMuted }}>{detail}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
