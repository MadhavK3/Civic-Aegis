import React from 'react';
import { Radio, Grid3x3, Compass, Maximize2, Minimize2 } from 'lucide-react';
import type { PoleId, PoleState } from '../../types/telemetry';
import { PoleSelectDropdown } from '../PoleSelectDropdown';
import { DEFAULT_POLES } from '../../constants/polesCatalog';

interface MapHeaderBarProps {
  selectedPoleId?: PoleId;
  onSelectPoleId?: (poleId: PoleId) => void;
  poleStateMap?: Record<number, PoleState>;
  showMeshLinks: boolean;
  onToggleMeshLinks: () => void;
  showCoverage: boolean;
  onToggleCoverage: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

const pill = (active: boolean): React.CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
  padding: '9px 18px',
  borderRadius: '9999px',
  fontSize: '14px',
  fontWeight: 600,
  border: `1.5px solid ${active ? '#2563eb' : '#cbd8ea'}`,
  backgroundColor: active ? '#ffffff' : '#f8fafc',
  color: active ? '#1d4ed8' : '#64748b',
  boxShadow: active ? '0 2px 8px rgba(37, 99, 235, 0.12)' : 'none',
  cursor: 'pointer'
});

export const MapHeaderBar: React.FC<MapHeaderBarProps> = ({
  selectedPoleId,
  onSelectPoleId,
  poleStateMap,
  showMeshLinks,
  onToggleMeshLinks,
  showCoverage,
  onToggleCoverage,
  showGrid,
  onToggleGrid,
  isFullscreen,
  onToggleFullscreen
}) => {
  return (
    <div
      style={{
        backgroundColor: '#ffffff',
        border: '1px solid #e6edf5', boxShadow: '0 6px 24px rgba(15, 45, 90, 0.06), 0 1px 2px rgba(15, 45, 90, 0.04)',
        borderRadius: '16px',
        padding: '14px 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px'
      }}
    >
      {/* Left: Focused Node Selector */}
      <div>
        {selectedPoleId && onSelectPoleId ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '14px', fontWeight: '700', color: '#0f1f3a' }}>
              Inspect Node:
            </span>
            <PoleSelectDropdown
              poles={DEFAULT_POLES}
              selectedPoleId={selectedPoleId}
              onSelectPole={onSelectPoleId}
              poleStateMap={poleStateMap}
              width="220px"
              size="sm"
            />
          </div>
        ) : <div />}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>

        <button
          onClick={onToggleMeshLinks}
          aria-pressed={showMeshLinks}
          style={pill(showMeshLinks)}
        >
          <Radio style={{ width: '16px', height: '16px' }} />
          Mesh RF Links
        </button>

        <button
          onClick={onToggleCoverage}
          aria-pressed={showCoverage}
          style={pill(showCoverage)}
        >
          <Grid3x3 style={{ width: '16px', height: '16px' }} />
          Coverage Radius
        </button>

        <button
          onClick={onToggleGrid}
          aria-pressed={showGrid}
          style={pill(showGrid)}
        >
          <Compass style={{ width: '16px', height: '16px' }} />
          Grid Overlay
        </button>

        <button
          onClick={onToggleFullscreen}
          style={pill(false)}
        >
          {isFullscreen ? <Minimize2 style={{ width: '16px', height: '16px' }} /> : <Maximize2 style={{ width: '16px', height: '16px' }} />}
          {isFullscreen ? 'Exit Fullscreen' : 'Expand'}
        </button>
      </div>
    </div>
  );
};
