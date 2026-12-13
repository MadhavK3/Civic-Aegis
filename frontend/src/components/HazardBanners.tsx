import React from 'react';
import { AlertTriangle, WifiOff } from 'lucide-react';
import type { PoleId, PoleState } from '../types/telemetry';

interface HazardBannersProps {
  downPoles: PoleId[];
  offlinePoles: PoleId[];
  activePoleTab: PoleId;
  setActivePoleTab: (id: PoleId) => void;
  selectedState: PoleState;
}

export const HazardBanners: React.FC<HazardBannersProps> = ({
  downPoles,
  offlinePoles,
  activePoleTab,
  setActivePoleTab,
  selectedState
}) => {
  return (
    <>
      {/* Global Pole Down (Tilt) Critical Alert */}
      {downPoles.length > 0 && (
        <div style={{
          backgroundColor: '#fef2f2',
          border: '1px solid #fca5a5',
          borderLeft: '5px solid #e11d48',
          borderRadius: '8px',
          padding: '14px 18px',
          marginBottom: '16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <AlertTriangle style={{ width: '22px', height: '22px', color: '#e11d48', flexShrink: 0 }} />
            <div>
              <strong style={{ fontSize: '14px', color: '#dc2626' }}>
                Critical Hardware Alert: Pole Down (Tilt Switch Triggered) on {downPoles.map((id) => `Pole ${id}`).join(', ')}
              </strong>
              <p style={{ fontSize: '12px', color: '#dc2626', marginTop: '2px' }}>
                Hardware tilt sensor indicates pole is no longer upright. Immediate physical inspection recommended.
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            {downPoles.map((poleId) => (
              <button
                key={poleId}
                onClick={() => setActivePoleTab(poleId)}
                style={{
                  padding: '5px 12px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: '700',
                  cursor: 'pointer',
                  backgroundColor: '#ffffff',
                  border: '1px solid #fca5a5',
                  color: '#e11d48'
                }}
              >
                Inspect Pole {poleId}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Global Offline Nodes Alert */}
      {offlinePoles.length > 0 && (
        <div style={{
          backgroundColor: '#fffbeb',
          border: '1px solid #fde68a',
          borderLeft: '5px solid #d97706',
          borderRadius: '8px',
          padding: '14px 18px',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <WifiOff style={{ width: '22px', height: '22px', color: '#b45309', flexShrink: 0 }} />
            <div>
              <strong style={{ fontSize: '14px', color: '#b45309' }}>
                Node Transmission Offline: {offlinePoles.map((id) => `Pole ${id}`).join(', ')}
              </strong>
              <p style={{ fontSize: '12px', color: '#b45309', marginTop: '2px' }}>
                No mesh radio packets received for over 7 seconds. Gateway is awaiting heartbeat.
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            {offlinePoles.map((poleId) => (
              <button
                key={poleId}
                onClick={() => setActivePoleTab(poleId)}
                style={{
                  padding: '5px 12px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: '700',
                  cursor: 'pointer',
                  backgroundColor: '#ffffff',
                  border: '1px solid #fde68a',
                  color: '#b45309'
                }}
              >
                View Pole {poleId}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Selected Pole Outage Banner: Pole Down (Tilt) */}
      {selectedState.isDown && (
        <div style={{
          backgroundColor: '#fef2f2',
          border: '1px solid #fca5a5',
          borderRadius: '8px',
          padding: '16px 20px',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <AlertTriangle style={{ width: '28px', height: '28px', color: '#dc2626', flexShrink: 0 }} />
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: '700', color: '#dc2626', margin: 0 }}>
                Pole {activePoleTab} is DOWN (Tilt Sensor Triggered)
              </h2>
              <p style={{ fontSize: '13px', color: '#dc2626', marginTop: '3px', margin: 0 }}>
                <strong>Hazard Alert:</strong> Pole vertical tilt switch is in a tilted state (is_upright = false). Check pole foundation and alignment.
              </p>
            </div>
          </div>
          <div style={{
            padding: '6px 14px',
            backgroundColor: '#fef2f2',
            border: '1px solid #fca5a5',
            borderRadius: '8px',
            fontSize: '12px',
            fontWeight: '700',
            color: '#dc2626',
            whiteSpace: 'nowrap'
          }}>
            POLE DOWN
          </div>
        </div>
      )}

      {/* Selected Pole Outage Banner: Offline (Heartbeat Timeout) */}
      {!selectedState.isDown && selectedState.isOffline && (
        <div style={{
          backgroundColor: '#fffbeb',
          border: '1px solid #fde68a',
          borderRadius: '8px',
          padding: '16px 20px',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <WifiOff style={{ width: '28px', height: '28px', color: '#b45309', flexShrink: 0 }} />
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: '700', color: '#b45309', margin: 0 }}>
                Pole {activePoleTab} is OFFLINE (Radio Silence)
              </h2>
              <p style={{ fontSize: '13px', color: '#b45309', marginTop: '3px', margin: 0 }}>
                <strong>Diagnostic:</strong> No mesh packet received for {selectedState.secondsSince ?? '>7'} seconds. Check node power supply or mesh routing.
              </p>
            </div>
          </div>
          <div style={{
            padding: '6px 14px',
            backgroundColor: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: '8px',
            fontSize: '12px',
            fontWeight: '700',
            color: '#b45309',
            whiteSpace: 'nowrap'
          }}>
            OFFLINE
          </div>
        </div>
      )}

    </>
  );
};
