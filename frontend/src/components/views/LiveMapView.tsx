import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import type { PoleId, TelemetryPacket, PoleState } from '../../types/telemetry';
import { POLE_GEO_CONFIGS } from '../../constants/mapConfig';
import { MapHeaderBar } from '../map/MapHeaderBar';
import { MapNodeDetails } from '../map/MapNodeDetails';
import { LeafletPoleMap, type PoleMapStatus } from '../map/LeafletPoleMap';

// three.js only loads once the Live Map is open, so no other page pays for it
const loadInspection = () => import('../map/inspection/PoleInspectionOverlay');
const PoleInspectionOverlay = lazy(loadInspection);

interface LiveMapViewProps {
  poleStateMap: Record<PoleId, PoleState>;
  latestPole1: TelemetryPacket | null;
  latestPole2: TelemetryPacket | null;
  latestPole3: TelemetryPacket | null;
  onSelectPole: (poleId: PoleId) => void;
  initialSelectedPoleId?: PoleId;
}

export const LiveMapView: React.FC<LiveMapViewProps> = ({
  poleStateMap,
  latestPole1,
  latestPole2,
  latestPole3,
  onSelectPole,
  initialSelectedPoleId = 3
}) => {
  const [selectedPoleId, setSelectedPoleId] = useState<PoleId>(initialSelectedPoleId);
  const [showCoverage, setShowCoverage] = useState<boolean>(true);
  const [showMeshLinks, setShowMeshLinks] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [inspectOrigin, setInspectOrigin] = useState<{ x: number; y: number } | null>(null);
  const [isInspecting, setIsInspecting] = useState<boolean>(false);

  useEffect(() => {
    // Warm the 3D chunk in idle time so the first pole click opens without a pause
    const id = window.setTimeout(() => void loadInspection().catch(() => undefined), 1500);
    return () => window.clearTimeout(id);
  }, []);

  // Sync state if initialSelectedPoleId changes (e.g. navigation from SOS box)
  React.useEffect(() => {
    if (initialSelectedPoleId) {
      setSelectedPoleId(initialSelectedPoleId);
    }
  }, [initialSelectedPoleId]);

  const packets: Record<PoleId, TelemetryPacket | null> = {
    1: latestPole1,
    2: latestPole2,
    3: latestPole3
  };

  // Safe fallback if selectedPoleId is not in POLE_GEO_CONFIGS
  const selectedPole = POLE_GEO_CONFIGS[selectedPoleId] || POLE_GEO_CONFIGS[3] || Object.values(POLE_GEO_CONFIGS)[0];
  const selectedPacket = packets[selectedPoleId] || null;

  const getNodeStatus = (poleId: PoleId) => {
    const st = poleStateMap ? poleStateMap[poleId] : null;
    const pkt = packets ? packets[poleId] : null;
    if (st?.isDown || pkt?.is_upright === false) {
      return { label: 'TILT / TOPPLED', color: '#dc2626', bg: '#fef2f2', border: '#fca5a5' };
    }
    if (poleId === 1 && (pkt?.voltage || 0) > 5.0) {
      return { label: 'STRAY VOLTAGE LEAKAGE', color: '#dc2626', bg: '#fef2f2', border: '#fca5a5' };
    }
    if (poleId === 2 && (pkt?.voltage || 0) > 260.0) {
      return { label: 'GRID OVERVOLTAGE', color: '#dc2626', bg: '#fef2f2', border: '#fca5a5' };
    }
    if (pkt?.is_ml_anomaly) {
      return { label: 'ML ANOMALY', color: '#7c3aed', bg: '#faf5ff', border: '#e9d5ff' };
    }
    if (st?.isOffline) {
      return { label: 'OFFLINE', color: '#b45309', bg: '#fffbeb', border: '#fde68a' };
    }
    return { label: 'OPTIMAL ONLINE', color: '#059669', bg: '#ecfdf5', border: '#a7f3d0' };
  };

  const geoPoles = useMemo(() => Object.values(POLE_GEO_CONFIGS), []);
  const statusByPole: Record<number, PoleMapStatus> = {};
  for (const pole of geoPoles) {
    const id = pole.id as PoleId;
    const st = poleStateMap?.[id];
    const online = Boolean(packets[id]) && st?.isOffline === false;
    const label = getNodeStatus(id).label;
    statusByPole[id] = { online, hazard: online && label !== 'OPTIMAL ONLINE' && label !== 'OFFLINE' ? label : null };
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', padding: '4px', borderRadius: '18px', background: 'linear-gradient(180deg, #eef5ff 0%, #f7faff 100%)' }}>
      <MapHeaderBar
        selectedPoleId={selectedPoleId}
        onSelectPoleId={setSelectedPoleId}
        poleStateMap={poleStateMap}
        showMeshLinks={showMeshLinks}
        onToggleMeshLinks={() => setShowMeshLinks(!showMeshLinks)}
        showCoverage={showCoverage}
        onToggleCoverage={() => setShowCoverage(!showCoverage)}
        showGrid={showGrid}
        onToggleGrid={() => setShowGrid(!showGrid)}
        isFullscreen={isFullscreen}
        onToggleFullscreen={() => setIsFullscreen(!isFullscreen)}
      />

      <div className="nk-livemap-grid" style={{ position: 'relative', display: 'grid', gridTemplateColumns: isFullscreen ? '1fr' : 'minmax(0, 1fr) 380px', gap: '18px', alignItems: 'stretch' }}>
        <div style={{ backgroundColor: '#ffffff', border: '1px solid #dbe6f3', boxShadow: '0 8px 28px rgba(15, 45, 90, 0.08)', borderRadius: '16px', position: 'relative', isolation: 'isolate', height: isFullscreen ? '780px' : undefined, minHeight: '640px', overflow: 'hidden' }}>
          <LeafletPoleMap
            poles={geoPoles}
            statusByPole={statusByPole}
            selectedPoleId={selectedPoleId}
            onSelectPole={setSelectedPoleId}
            showMeshLinks={showMeshLinks}
            showCoverage={showCoverage}
            showGrid={showGrid}
            inspectingPoleId={isInspecting ? selectedPoleId : null}
            onInspectPole={(id, origin) => {
              setSelectedPoleId(id);
              setInspectOrigin(origin);
              setIsInspecting(true);
            }}
          />
        </div>

        <MapNodeDetails
          selectedPole={selectedPole}
          selectedPacket={selectedPacket}
          poleState={poleStateMap?.[selectedPoleId] ?? null}
          statusInfo={getNodeStatus(selectedPoleId)}
          onSelectPole={onSelectPole}
        />

        {isInspecting && (
          <Suspense fallback={<div className="nk-pole3d-loading" role="status">Loading 3D pole view…</div>}>
            <PoleInspectionOverlay
              poleId={selectedPoleId}
              origin={inspectOrigin}
              poles={geoPoles}
              packets={packets}
              poleStateMap={poleStateMap}
              statusByPole={statusByPole}
              onSwitchPole={setSelectedPoleId}
              onClose={() => setIsInspecting(false)}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
};
