import React from 'react';
import { AlertTriangle, CheckCircle2, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import type { TelemetryPacket } from '../../types/telemetry';
import { nodeLabel } from '../../state/nodes';
import { isTilted, tiltAngleText, tiltSwitchText } from '../../utils/tilt';

export type SortColumn =
  | 'seq'
  | 'pole_id'
  | 'is_upright'
  | 'tilt_angle'
  | 'voltage'
  | 'water_depth'
  | 'power'
  | 'anomaly_score';

export type SortDirection = 'asc' | 'desc';

export interface HistoryTableProps {
  records: TelemetryPacket[];
  isLoading: boolean;
  searchQuery: string;
  sortColumn: SortColumn;
  sortDirection: SortDirection;
  onSort: (col: SortColumn) => void;
  onInspect: (packet: TelemetryPacket) => void;
}

export const HistoryTable: React.FC<HistoryTableProps> = ({
  records,
  isLoading,
  searchQuery,
  sortColumn,
  sortDirection,
  onSort,
  onInspect
}) => {
  const formatTimestamp = (ts: number | string) => {
    if (!ts) return 'No data';
    const d = typeof ts === 'number' ? new Date(ts > 1e11 ? ts : ts * 1000) : new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  const renderSortHeader = (label: string, column: SortColumn, align: 'left' | 'right' = 'left') => {
    const isSorted = sortColumn === column;
    return (
      <th
        onClick={() => onSort(column)}
        style={{
          padding: '12px 16px',
          textAlign: align,
          cursor: 'pointer',
          userSelect: 'none',
          color: isSorted ? '#2563eb' : '#475569',
          fontWeight: isSorted ? '700' : '600'
        }}
      >
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <span>{label}</span>
          {isSorted ? (
            sortDirection === 'asc' ? <ArrowUp style={{ width: '13px', height: '13px', color: '#2563eb' }} />
              : <ArrowDown style={{ width: '13px', height: '13px', color: '#2563eb' }} />
          ) : (
            <ArrowUpDown style={{ width: '12px', height: '12px', color: '#94a3b8', opacity: 0.6 }} />
          )}
        </div>
      </th>
    );
  };

  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
        <thead>
          <tr style={{ backgroundColor: '#f5f8fc', borderBottom: '1px solid #f1f5f9' }}>
            {renderSortHeader('Seq / Timestamp', 'seq')}
            {renderSortHeader('Node', 'pole_id')}
            {renderSortHeader('Tilt switch', 'is_upright')}
            {renderSortHeader('Tilt angle', 'tilt_angle')}
            {renderSortHeader('Voltage', 'voltage')}
            {renderSortHeader('Water Depth', 'water_depth')}
            {renderSortHeader('Power Grid', 'power')}
            {renderSortHeader('ML Anomaly', 'anomaly_score')}
            <th style={{ padding: '12px 16px', textAlign: 'right', color: '#475569', fontWeight: '600' }}>
              Payload
            </th>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <tr>
              <td colSpan={9} style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                Loading telemetry records
              </td>
            </tr>
          ) : records.length === 0 ? (
            <tr>
              <td colSpan={9} style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                {searchQuery ? `No telemetry records matched "${searchQuery}".` : 'No telemetry records available.'}
              </td>
            </tr>
          ) : (
            records.map((r, idx) => {
              const isSurge = (r.voltage || 0) > 5.0;
              const isTilt = isTilted(r);

              return (
                <tr
                  key={`${r.seq}-${r.timestamp}-${idx}`}
                  style={{
                    borderBottom: '1px solid #f1f5f9',
                    backgroundColor: isTilt || isSurge ? '#fef2f2' : 'transparent',
                    transition: 'background-color 0.15s ease'
                  }}
                >
                  <td style={{ padding: '12px 16px' }}>
                    <div style={{ fontWeight: '700', color: '#0f172a' }}>#{r.seq}</div>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>{formatTimestamp(r.timestamp)}</div>
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <span style={{ fontSize: '11px', fontWeight: '700', padding: '3px 8px', borderRadius: '4px', backgroundColor: '#eff6ff', color: '#2563eb' }}>
                      {nodeLabel(r.pole_id)}
                    </span>
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    {r.is_upright === false ? (
                      <span className="nk-hazard-text" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <AlertTriangle size={13} />
                        Tilted
                      </span>
                    ) : r.is_upright === true ? (
                      <span style={{ fontWeight: 600, color: '#059669', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <CheckCircle2 size={13} />
                        Upright
                      </span>
                    ) : (
                      <span className="nk-muted">{tiltSwitchText(r)}</span>
                    )}
                  </td>
                  <td style={{ padding: '12px 16px' }} className={r.tilt_angle === null ? 'nk-muted' : undefined}>
                    {tiltAngleText(r)}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    {r.voltage !== null && r.voltage !== undefined ? (
                      <span style={{ fontWeight: '600', color: isSurge ? '#dc2626' : '#0f172a' }}>
                        {r.voltage.toFixed(1)} V
                      </span>
                    ) : (
                      <span style={{ color: '#94a3b8' }}>Not Connected</span>
                    )}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    {r.water_depth !== null && r.water_depth !== undefined ? (
                      <span style={{ fontWeight: '600', color: '#0f172a' }}>
                        {r.water_depth.toFixed(1)} cm
                      </span>
                    ) : (
                      <span style={{ color: '#94a3b8' }}>Not Connected</span>
                    )}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    {r.power !== null && r.power !== undefined ? (
                      <span style={{ fontWeight: '600', color: '#0f172a' }}>
                        {r.power.toFixed(1)} W
                      </span>
                    ) : (
                      <span style={{ color: '#94a3b8' }}>Not Connected</span>
                    )}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    {r.anomaly_score !== null && r.anomaly_score !== undefined ? (
                      <span style={{ fontSize: '11px', fontWeight: r.is_ml_anomaly ? '700' : '500', color: r.is_ml_anomaly ? '#dc2626' : '#475569' }}>
                        {r.anomaly_score.toFixed(2)} {r.is_ml_anomaly ? '(anomaly)' : '(normal)'}
                      </span>
                    ) : (
                      <span style={{ color: '#94a3b8' }}>Warming up</span>
                    )}
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                    <button
                      onClick={() => onInspect(r)}
                      style={{
                        padding: '4px 8px',
                        borderRadius: '4px',
                        border: '1px solid #d5dfeb',
                        backgroundColor: '#ffffff',
                        color: '#334155',
                        fontSize: '11px',
                        fontWeight: '600',
                        cursor: 'pointer'
                      }}
                    >
                      View JSON
                    </button>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
};
