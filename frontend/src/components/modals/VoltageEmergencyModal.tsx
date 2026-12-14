import React from 'react';
import { ShieldAlert, Zap, Compass, MapPin, Volume2, VolumeX, X } from 'lucide-react';
import type { PoleId } from '../../types/telemetry';
import type { Emergency } from '../../hooks/useEmergencyAlarm';
import { getNode, nodeLabel } from '../../state/nodes';
import { useFocusTrap } from '../ui/useFocusTrap';

interface VoltageEmergencyModalProps {
  /** Emergencies the operator has not acknowledged yet */
  emergencies: Emergency[];
  onAcknowledge: () => void;
  audioMuted: boolean;
  onToggleMute: () => void;
  onNavigateToLocation: (poleId: PoleId) => void;
}

const buttonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '9px 14px',
  borderRadius: '8px',
  fontSize: '13px',
  fontWeight: 700,
  border: '1px solid #d5dfeb',
  backgroundColor: '#ffffff',
  color: '#334155',
  cursor: 'pointer'
};

export const VoltageEmergencyModal: React.FC<VoltageEmergencyModalProps> = ({
  emergencies,
  onAcknowledge,
  audioMuted,
  onToggleMute,
  onNavigateToLocation
}) => {
  // The siren is sounding: keyboard users land on the dialog and cannot tab behind it
  const dialogRef = useFocusTrap<HTMLDivElement>(emergencies.length > 0);
  if (emergencies.length === 0) return null;

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', background: 'rgba(15, 23, 42, 0.6)' }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby="emergency-title"
        style={{ width: '100%', maxWidth: '520px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', backgroundColor: '#ffffff', border: '2px solid #dc2626', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 25px 60px rgba(127, 29, 29, 0.45)' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '14px 18px', backgroundColor: '#dc2626', color: '#ffffff' }}>
          <h3 id="emergency-title" style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: 0, fontSize: '17px', fontWeight: 800 }}>
            <ShieldAlert size={22} aria-hidden="true" />
            Electrical hazard: keep clear
          </h3>
          <button type="button" onClick={onAcknowledge} aria-label="Acknowledge and close" style={{ display: 'flex', background: 'none', border: 'none', color: '#ffffff', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>

        <ul style={{ listStyle: 'none', margin: 0, padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: '10px', overflowY: 'auto' }}>
          {emergencies.map((e) => {
            const node = getNode(e.poleId);
            const Icon = e.kind === 'voltage' ? Zap : Compass;
            return (
              <li key={e.key} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px', border: '1px solid #fca5a5', backgroundColor: '#fef2f2', borderRadius: '8px' }}>
                <Icon size={24} color="#dc2626" style={{ flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '14px', fontWeight: 800, color: '#0f172a' }}>
                    {nodeLabel(e.poleId)}: {e.kind === 'voltage' ? `voltage ${e.value?.toFixed(1)} V` : 'tilted or fallen'}
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748b' }}>
                    {node?.name}
                    {e.signalLost && <strong style={{ color: '#b91c1c' }}> Signal lost, treat as still live</strong>}
                  </div>
                </div>
                <button type="button" onClick={() => onNavigateToLocation(e.poleId)} style={buttonStyle}>
                  <MapPin size={15} /> Map
                </button>
              </li>
            );
          })}
        </ul>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', padding: '12px 18px', borderTop: '1px solid #e6edf5', flexWrap: 'wrap' }}>
          <button type="button" onClick={onToggleMute} style={buttonStyle}>
            {audioMuted ? <VolumeX size={15} color="#dc2626" /> : <Volume2 size={15} color="#2563eb" />}
            {audioMuted ? 'Unmute siren' : 'Mute siren'}
          </button>
          <button type="button" onClick={onAcknowledge} style={{ ...buttonStyle, backgroundColor: '#dc2626', borderColor: '#dc2626', color: '#ffffff' }}>
            Acknowledge and stop siren
          </button>
        </div>
      </div>
    </div>
  );
};
