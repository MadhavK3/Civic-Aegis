import React from 'react';
import type { PoleId } from '../../types/telemetry';
import { nodeLabel } from '../../state/nodes';

interface ReportExecutiveSummaryProps {
  selectedPole: PoleId | 'all';
  timeWindow: '1h' | '6h' | '24h' | '7d';
  generatedAt: Date;
  totalSamples: number;
  criticalCount: number;
  warningCount: number;
}

export const ReportExecutiveSummary: React.FC<ReportExecutiveSummaryProps> = ({
  selectedPole,
  timeWindow,
  generatedAt,
  totalSamples,
  criticalCount,
  warningCount
}) => {
  return (
    <>
      {/* Document Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #0f172a', paddingBottom: '16px' }}>
        <div>
          <div style={{ fontSize: '12px', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#2563eb' }}>
            CIVIC-AEGIS Niriksha Prototype Safety Report
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: '800', color: '#0f172a', marginTop: '4px' }}>
            Mesh Fleet Telemetry & Safety Report
          </h1>
          <p style={{ fontSize: '13px', color: '#64748b', marginTop: '2px' }}>
            Scope: {selectedPole === 'all' ? 'All nodes' : nodeLabel(selectedPole)}, window: {timeWindow}
          </p>
        </div>
        <div style={{ textAlign: 'right', fontSize: '12px', color: '#64748b' }}>
          <div><strong>Generated:</strong> {generatedAt.toLocaleString()}</div>
          <div><strong>Total Samples:</strong> {totalSamples.toLocaleString()} frames</div>
        </div>
      </div>

      {/* Executive Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
        <div style={{ padding: '16px', backgroundColor: '#f5f8fc', border: '1px solid #e6edf5', borderRadius: '8px' }}>
          <span style={{ fontSize: '11px', fontWeight: '600', color: '#64748b' }}>Total Data Frames</span>
          <div style={{ fontSize: '22px', fontWeight: '800', color: '#0f172a', marginTop: '4px' }}>
            {totalSamples.toLocaleString()}
          </div>
        </div>

        <div style={{ padding: '16px', backgroundColor: '#f5f8fc', border: '1px solid #e6edf5', borderRadius: '8px' }}>
          <span style={{ fontSize: '11px', fontWeight: '600', color: '#64748b' }}>Critical Safety Alerts</span>
          <div style={{ fontSize: '22px', fontWeight: '800', color: criticalCount > 0 ? '#dc2626' : '#059669', marginTop: '4px' }}>
            {criticalCount}
          </div>
          <span style={{ fontSize: '11px', color: '#64748b', marginTop: '4px', display: 'block' }}>
            Voltage Surge & Collapse Events
          </span>
        </div>

        <div style={{ padding: '16px', backgroundColor: '#f5f8fc', border: '1px solid #e6edf5', borderRadius: '8px' }}>
          <span style={{ fontSize: '11px', fontWeight: '600', color: '#64748b' }}>Warning Advisories</span>
          <div style={{ fontSize: '22px', fontWeight: '800', color: warningCount > 0 ? '#b45309' : '#059669', marginTop: '4px' }}>
            {warningCount}
          </div>
          <span style={{ fontSize: '11px', color: '#64748b', marginTop: '4px', display: 'block' }}>
            ML Anomaly &amp; Telemetry Notices
          </span>
        </div>
      </div>
    </>
  );
};
