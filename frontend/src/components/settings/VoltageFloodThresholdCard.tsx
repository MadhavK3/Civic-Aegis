import React from 'react';
import { Sliders } from 'lucide-react';

export interface VoltageFloodThresholdCardProps {
  pole1SiteThreshold: string;
  setPole1SiteThreshold: (val: string) => void;
  pole2SiteThreshold: string;
  setPole2SiteThreshold: (val: string) => void;
  onApply: () => void;
}

export const VoltageFloodThresholdCard: React.FC<VoltageFloodThresholdCardProps> = ({
  pole1SiteThreshold,
  setPole1SiteThreshold,
  pole2SiteThreshold,
  setPole2SiteThreshold,
  onApply
}) => {
  return (
    <section style={{
      backgroundColor: '#ffffff',
      border: '1px solid #e6edf5',
      borderRadius: '14px',
      padding: '20px',
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
      boxShadow: '0 6px 24px rgba(15, 45, 90, 0.06), 0 1px 2px rgba(15, 45, 90, 0.04)'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', borderBottom: '1px solid #f1f5f9', paddingBottom: '10px' }}>
        <div style={{ width: '28px', height: '28px', borderRadius: '8px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb' }}>
          <Sliders style={{ width: '16px', height: '16px' }} />
        </div>
        <div>
          <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#0f172a', margin: 0 }}>
            FloodCast Site Escalation Thresholds
          </h3>
          <span style={{ fontSize: '11px', color: '#64748b' }}>
            Locally calibrated water-depth warning limits per pole (cm)
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
        <div style={{ fontSize: '11.5px', color: '#475569', backgroundColor: '#f5f8fc', border: '1px solid #e6edf5', borderRadius: '8px', padding: '8px 10px' }}>
          <strong>Electrical Sensing Separation:</strong> Pole 1 monitors stray voltage via ZMPT101B (&gt;5.0V); Pole 2 monitors mains grid via PZEM-004T (&gt;260V surge). Neither guarantees dry-looking water is safe.
        </div>

        <div>
          <label htmlFor="settings-pole1-thresh" style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#334155', marginBottom: '4px' }}>
            Pole 1 Warning Threshold (cm)
          </label>
          <input
            id="settings-pole1-thresh"
            type="number"
            min="1"
            step="0.5"
            placeholder="Unconfigured (calibrate locally)"
            value={pole1SiteThreshold}
            onChange={(e) => setPole1SiteThreshold(e.target.value)}
            style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #d5dfeb', fontSize: '12px', color: '#0f172a' }}
          />
          <span style={{ fontSize: '10.5px', color: '#64748b', display: 'block', marginTop: '2px' }}>
            Requires local pole foundation &amp; junction box calibration.
          </span>
        </div>

        <div>
          <label htmlFor="settings-pole2-thresh" style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#334155', marginBottom: '4px' }}>
            Pole 2 Warning Threshold (cm)
          </label>
          <input
            id="settings-pole2-thresh"
            type="number"
            min="1"
            step="0.5"
            placeholder="Unconfigured (calibrate locally)"
            value={pole2SiteThreshold}
            onChange={(e) => setPole2SiteThreshold(e.target.value)}
            style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #d5dfeb', fontSize: '12px', color: '#0f172a' }}
          />
          <span style={{ fontSize: '10.5px', color: '#64748b', display: 'block', marginTop: '2px' }}>
            Pole 3 (Gateway Hub) has no water-depth sensor fitted.
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={onApply}
        style={{
          marginTop: 'auto',
          padding: '8px 12px',
          borderRadius: '8px',
          backgroundColor: '#0f2c4f',
          color: '#ffffff',
          border: 'none',
          fontWeight: '600',
          fontSize: '12px',
          cursor: 'pointer',
          transition: 'all 0.15s ease'
        }}
      >
        Save FloodCast Site Thresholds
      </button>
    </section>
  );
};
