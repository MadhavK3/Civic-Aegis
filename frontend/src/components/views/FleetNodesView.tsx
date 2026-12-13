import React, { useState, useMemo, useCallback } from 'react';
import type { PoleId, TelemetryPacket, PoleState } from '../../types/telemetry';
import { FleetFilterBar, type FleetStatusFilter } from '../fleet/FleetFilterBar';
import { FleetNodeCard, type FleetAccent } from '../fleet/FleetNodeCard';
import { FleetMapDialog } from '../fleet/FleetMapDialog';
import type { PoleMapStatus } from '../map/LeafletPoleMap';
import { POLE_GEO_CONFIGS } from '../../constants/mapConfig';
import '../fleet/fleetNodes.css';

interface FleetNodesViewProps {
  poleStateMap: Record<PoleId, PoleState>;
  latestPole1: TelemetryPacket | null;
  latestPole2: TelemetryPacket | null;
  latestPole3: TelemetryPacket | null;
  onSelectPole: (poleId: PoleId) => void;
}

interface FleetPole {
  id: PoleId;
  name: string;
  type: string;
  isRoot: boolean;
  /** Hardware and role terms from the flashed firmware, so "search by sensor" finds the right pole */
  keywords: string;
  packet: TelemetryPacket | null;
}

const ACCENTS: Record<number, FleetAccent> = {
  1: { border: '#3b82f6', soft: 'rgba(59, 130, 246, 0.16)', wave: ['#93c5fd', '#3b82f6'] },
  2: { border: '#f59e0b', soft: 'rgba(245, 158, 11, 0.18)', wave: ['#fde68a', '#f59e0b'] },
  3: { border: '#14b8a6', soft: 'rgba(20, 184, 166, 0.16)', wave: ['#99f6e4', '#14b8a6'] }
};
const FALLBACK_ACCENT: FleetAccent = { border: '#64748b', soft: 'rgba(100, 116, 139, 0.14)', wave: ['#cbd5e1', '#64748b'] };

export const FleetNodesView: React.FC<FleetNodesViewProps> = ({
  poleStateMap,
  latestPole1,
  latestPole2,
  latestPole3,
  onSelectPole
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<FleetStatusFilter>('all');
  const [isFilterOpen, setIsFilterOpen] = useState<boolean>(false);
  const [mapPoleId, setMapPoleId] = useState<PoleId | null>(null);

  const allPoles: FleetPole[] = useMemo(() => [
    {
      id: 1,
      name: 'Pole 1 (Relay Node)',
      type: 'Leaf Sensor Node • Submersion & Tilt Alert',
      isRoot: false,
      keywords: 'relay leaf flood submersion hc-sr04 ultrasonic water depth zmpt101b voltage leakage sw-520d tilt',
      packet: latestPole1
    },
    {
      id: 2,
      name: 'Pole 2 (Relay Node)',
      type: 'Leaf Sensor Node • Power Monitor & Tilt',
      isRoot: false,
      keywords: 'relay leaf grid power pzem-004t current voltage energy frequency hc-sr04 ultrasonic water depth sw-520d tilt',
      packet: latestPole2
    },
    {
      id: 3,
      name: 'Pole 3 (Root Hub)',
      type: 'Gateway & Mesh Master Node • 6-Axis IMU',
      isRoot: true,
      keywords: 'root hub gateway mesh master sink mpu6050 imu accelerometer gyroscope tilt angle usb serial uart',
      packet: latestPole3
    }
  ], [latestPole1, latestPole2, latestPole3]);

  const isOnline = useCallback((pole: FleetPole) => Boolean(pole.packet) && poleStateMap[pole.id]?.isOffline === false, [poleStateMap]);

  const filteredPoles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPoles.filter((pole) => {
      const state = poleStateMap[pole.id];
      const isDown = state?.isDown || pole.packet?.is_upright === false;
      const online = isOnline(pole);

      if (statusFilter === 'down' && !isDown) return false;
      if (statusFilter === 'offline' && online) return false;
      if (statusFilter === 'online' && (!online || isDown)) return false;

      if (q) {
        const haystack = `${pole.name} ${pole.type} ${pole.keywords} pole ${pole.id} p${pole.id} #${pole.id}`.toLowerCase();
        if (!haystack.includes(q) && String(pole.id) !== q) return false;
      }
      return true;
    });
  }, [allPoles, poleStateMap, searchQuery, statusFilter, isOnline]);

  const onlineCount = allPoles.filter(isOnline).length;

  const statusByPole = useMemo(() => {
    const out: Record<number, PoleMapStatus> = {};
    for (const pole of allPoles) {
      const online = isOnline(pole);
      const tilted = poleStateMap[pole.id]?.isDown || pole.packet?.is_upright === false;
      out[pole.id] = { online, hazard: online && tilted ? 'TILT / TOPPLED' : null };
    }
    return out;
  }, [allPoles, poleStateMap, isOnline]);

  const closeFilter = useCallback(() => setIsFilterOpen(false), []);
  const closeMap = useCallback(() => setMapPoleId(null), []);

  return (
    <div className="nk-fleet">
      <FleetFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        isFilterOpen={isFilterOpen}
        onToggleFilterOpen={() => setIsFilterOpen((prev) => !prev)}
        onCloseFilter={closeFilter}
        showingCount={filteredPoles.length}
        totalCount={allPoles.length}
        onlineCount={onlineCount}
      />

      <div className="nk-fleet-grid">
        {filteredPoles.length === 0 ? (
          <div className="nk-fleet-empty">No poles matched the current search or status filter.</div>
        ) : (
          filteredPoles.map((pole) => {
            const geo = POLE_GEO_CONFIGS[pole.id];
            return (
              <FleetNodeCard
                key={pole.id}
                id={pole.id}
                name={pole.name}
                type={pole.type}
                packet={pole.packet}
                state={poleStateMap[pole.id]}
                isRoot={pole.isRoot}
                accent={ACCENTS[pole.id] ?? FALLBACK_ACCENT}
                site={geo ? { lat: geo.lat, lng: geo.lng } : null}
                onSelectPole={onSelectPole}
                onExpandMap={setMapPoleId}
              />
            );
          })
        )}
      </div>

      {mapPoleId !== null && <FleetMapDialog poleId={mapPoleId} statusByPole={statusByPole} onClose={closeMap} />}
    </div>
  );
};
