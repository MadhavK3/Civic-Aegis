import React, { useState } from 'react';
import { ShieldCheck, Clock, ExternalLink, Check, UserPlus, Play } from 'lucide-react';
import type { AlertWorkflowStatus, PersistentAlert, PoleId } from '../../types/telemetry';
import { nodeLabel } from '../../state/nodes';

export interface AlertsTableProps {
  paginatedAlerts: PersistentAlert[];
  isAllPageSelected: boolean;
  onToggleSelectAll: () => void;
  unresolvedOnCurrentPageCount: number;
  selectedAlertIds: Set<number>;
  onToggleSelect: (id: number) => void;
  onSelectPole: (poleId: PoleId) => void;
  onAssignAlert?: (id: number, assignedTo: string, notes?: string) => void;
  onUpdateAlertStatus?: (id: number, status: AlertWorkflowStatus, operator?: string, notes?: string) => void;
  onResolveAlert: (id: number) => void;
  activeTab: 'unresolved' | 'all';
}

const STATUS_STYLE: Record<AlertWorkflowStatus, { bg: string; fg: string; border: string; dot: string }> = {
  UNRESOLVED: { bg: '#fef2f2', fg: '#dc2626', border: '#fca5a5', dot: '#ef4444' },
  ASSIGNED: { bg: '#eff6ff', fg: '#2563eb', border: '#bfdbfe', dot: '#2563eb' },
  IN_PROGRESS: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a', dot: '#f59e0b' },
  RESOLVED: { bg: '#ecfdf5', fg: '#059669', border: '#a7f3d0', dot: '#10b981' },
};

export const AlertsTable: React.FC<AlertsTableProps> = ({
  paginatedAlerts,
  isAllPageSelected,
  onToggleSelectAll,
  unresolvedOnCurrentPageCount,
  selectedAlertIds,
  onToggleSelect,
  onSelectPole,
  onAssignAlert,
  onUpdateAlertStatus,
  onResolveAlert,
  activeTab
}) => {
  const [assigningId, setAssigningId] = useState<number | null>(null);
  const [assigneeInput, setAssigneeInput] = useState<string>('');

  const submitAssign = (id: number) => {
    const trimmed = assigneeInput.trim();
    if (!trimmed) return;
    if (onAssignAlert) {
      onAssignAlert(id, trimmed);
    }
    setAssigningId(null);
  };

  return (
    <div style={{ overflowX: 'auto', border: '1px solid #e6edf5', borderRadius: '8px' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px' }}>
        <thead>
          <tr style={{ backgroundColor: '#f5f8fc', borderBottom: '1px solid #f1f5f9', color: '#475569', fontWeight: '600' }}>
            <th style={{ padding: '10px 14px', width: '40px', textAlign: 'center' }}>
              <input
                type="checkbox"
                checked={isAllPageSelected}
                onChange={onToggleSelectAll}
                disabled={unresolvedOnCurrentPageCount === 0}
                title="Select all open alerts on this page"
                style={{ cursor: unresolvedOnCurrentPageCount === 0 ? 'not-allowed' : 'pointer', accentColor: '#2563eb' }}
              />
            </th>
            <th style={{ padding: '10px 14px' }}>Status</th>
            <th style={{ padding: '10px 14px' }}>Severity</th>
            <th style={{ padding: '10px 14px' }}>Node</th>
            <th style={{ padding: '10px 14px' }}>Incident Title & Details</th>
            <th style={{ padding: '10px 14px' }}>Trigger Value</th>
            <th style={{ padding: '10px 14px' }}>Triggered Time</th>
            <th style={{ padding: '10px 14px' }}>Assignment / Resolution</th>
            <th style={{ padding: '10px 14px', textAlign: 'right' }}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {paginatedAlerts.length === 0 ? (
            <tr>
              <td colSpan={9} style={{ padding: '40px 14px', textAlign: 'center', color: '#94a3b8' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                  <ShieldCheck style={{ width: '32px', height: '32px', color: '#cbd5e1' }} />
                  <div style={{ fontWeight: '600', color: '#64748b' }}>
                    {activeTab === 'unresolved' ? 'No open alerts! All incidents have been resolved.' : 'No alerts match the selected filters.'}
                  </div>
                  <div style={{ fontSize: '11px' }}>
                    Alerts automatically record to PostgreSQL when telemetry thresholds are breached.
                  </div>
                </div>
              </td>
            </tr>
          ) : (
            paginatedAlerts.map((alert) => {
              const isOpen = alert.status !== 'RESOLVED';
              const isCrit = alert.severity === 'critical';
              const isWarn = alert.severity === 'warning';
              const isSelected = selectedAlertIds.has(alert.id);
              const badge = STATUS_STYLE[alert.status] || STATUS_STYLE.UNRESOLVED;

              const triggeredDate = alert.triggered_at ? new Date(alert.triggered_at) : null;
              const timeStr = triggeredDate ? triggeredDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'Unknown';
              const dateStr = triggeredDate ? triggeredDate.toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';

              return (
                <tr
                  key={alert.id}
                  style={{
                    borderBottom: '1px solid #f1f5f9',
                    backgroundColor: isSelected
                      ? '#eff6ff'
                      : isOpen
                      ? (isCrit ? '#fffbfc' : '#fffdfa')
                      : '#ffffff',
                    transition: 'background-color 0.15s ease'
                  }}
                >
                  <td style={{ padding: '12px 14px', textAlign: 'center', verticalAlign: 'middle' }}>
                    {isOpen ? (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect(alert.id)}
                        style={{ cursor: 'pointer', accentColor: '#2563eb' }}
                      />
                    ) : (
                      <span style={{ color: '#cbd5e1' }}>-</span>
                    )}
                  </td>

                  <td style={{ padding: '12px 14px', verticalAlign: 'middle' }}>
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      fontSize: '11px',
                      fontWeight: '700',
                      padding: '2px 8px',
                      borderRadius: '9999px',
                      backgroundColor: badge.bg,
                      color: badge.fg,
                      border: `1px solid ${badge.border}`
                    }}>
                      <span style={{
                        width: '6px',
                        height: '6px',
                        borderRadius: '50%',
                        backgroundColor: badge.dot
                      }} />
                      {alert.status}
                    </span>
                  </td>

                  <td style={{ padding: '12px 14px', verticalAlign: 'middle' }}>
                    <span style={{
                      fontSize: '11px',
                      fontWeight: '700',
                      textTransform: 'uppercase',
                      padding: '2px 7px',
                      borderRadius: '4px',
                      backgroundColor: isCrit ? '#fef2f2' : isWarn ? '#fffbeb' : '#f1f5f9',
                      color: isCrit ? '#dc2626' : isWarn ? '#b45309' : '#475569'
                    }}>
                      {alert.severity}
                    </span>
                  </td>

                  <td style={{ padding: '12px 14px', verticalAlign: 'middle' }}>
                    <button
                      onClick={() => onSelectPole(alert.pole_id)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '3px 8px',
                        borderRadius: '4px',
                        border: '1px solid #d5dfeb',
                        backgroundColor: '#f5f8fc',
                        color: '#0f172a',
                        fontWeight: '600',
                        fontSize: '11px',
                        cursor: 'pointer'
                      }}
                    >
                      {nodeLabel(alert.pole_id)}
                      <ExternalLink style={{ width: '10px', height: '10px', color: '#64748b' }} />
                    </button>
                  </td>

                  <td style={{ padding: '12px 14px', verticalAlign: 'middle', maxWidth: '300px' }}>
                    <div style={{ fontWeight: '600', color: '#0f172a' }}>
                      {alert.title}
                    </div>
                    <div style={{ color: '#64748b', fontSize: '11px', marginTop: '2px' }}>
                      {alert.description}
                    </div>
                  </td>

                  <td style={{ padding: '12px 14px', verticalAlign: 'middle', fontFamily: 'monospace', fontWeight: '600', color: '#334155' }}>
                    {alert.trigger_value !== null && alert.trigger_value !== undefined
                      ? `${alert.trigger_value} ${alert.unit || ''}`
                      : '-'}
                  </td>

                  <td style={{ padding: '12px 14px', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#334155', fontWeight: '500' }}>
                      <Clock style={{ width: '12px', height: '12px', color: '#94a3b8' }} />
                      {timeStr}
                    </div>
                    <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '1px' }}>
                      {dateStr}
                    </div>
                  </td>

                  <td style={{ padding: '12px 14px', verticalAlign: 'middle' }}>
                    {alert.status === 'RESOLVED' ? (
                      <div style={{ fontSize: '11px', color: '#059669' }}>
                        <div style={{ fontWeight: '600' }}>Resolved by {alert.resolved_by || 'Operator'}</div>
                        {alert.assigned_to && (
                          <div style={{ fontSize: '10px', color: '#64748b' }}>Assignee: {alert.assigned_to}</div>
                        )}
                      </div>
                    ) : alert.assigned_to ? (
                      <div style={{ fontSize: '11px', color: '#2563eb' }}>
                        <div style={{ fontWeight: '600' }}>Assigned: {alert.assigned_to}</div>
                        {alert.notes && (
                          <div style={{ fontSize: '10px', color: '#64748b' }}>{alert.notes}</div>
                        )}
                      </div>
                    ) : (
                      <span style={{ fontSize: '11px', color: '#dc2626', fontWeight: '500' }}>
                        Unassigned
                      </span>
                    )}
                  </td>

                  <td style={{ padding: '12px 14px', verticalAlign: 'middle', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {isOpen ? (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        {assigningId === alert.id ? (
                          <div style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
                            <input
                              type="text"
                              value={assigneeInput}
                              onChange={(e) => setAssigneeInput(e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && submitAssign(alert.id)}
                              placeholder="Responder"
                              style={{ width: '96px', padding: '3px 6px', fontSize: '11px', border: '1px solid #d5dfeb', borderRadius: '4px' }}
                            />
                            <button
                              disabled={!assigneeInput.trim()}
                                onClick={() => submitAssign(alert.id)}
                              style={{ padding: '4px 8px', borderRadius: '4px', border: '1px solid #2563eb', backgroundColor: '#eff6ff', color: '#2563eb', fontSize: '11px', fontWeight: '600', cursor: 'pointer' }}
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          onAssignAlert && (
                            <button
                              onClick={() => {
                                setAssigneeInput(alert.assigned_to || '');
                                setAssigningId(alert.id);
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '5px 8px',
                                borderRadius: '8px',
                                border: '1px solid #bfdbfe',
                                backgroundColor: '#eff6ff',
                                color: '#2563eb',
                                fontSize: '11px',
                                fontWeight: '600',
                                cursor: 'pointer'
                              }}
                            >
                              <UserPlus style={{ width: '12px', height: '12px' }} />
                              Assign
                            </button>
                          )
                        )}
                        {onUpdateAlertStatus && alert.status !== 'IN_PROGRESS' && (
                          <button
                            onClick={() => onUpdateAlertStatus(alert.id, 'IN_PROGRESS')}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '5px 8px',
                              borderRadius: '8px',
                              border: '1px solid #fde68a',
                              backgroundColor: '#fffbeb',
                              color: '#b45309',
                              fontSize: '11px',
                              fontWeight: '600',
                              cursor: 'pointer'
                            }}
                          >
                            <Play style={{ width: '11px', height: '11px' }} />
                            Track
                          </button>
                        )}
                        <button
                          onClick={() => onResolveAlert(alert.id)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '5px 10px',
                            borderRadius: '8px',
                            border: '1px solid #10b981',
                            backgroundColor: '#ecfdf5',
                            color: '#059669',
                            fontSize: '11px',
                            fontWeight: '600',
                            cursor: 'pointer'
                          }}
                        >
                          <Check style={{ width: '12px', height: '12px' }} />
                          Resolve
                        </button>
                      </div>
                    ) : (
                      <span style={{ fontSize: '11px', color: '#94a3b8', fontStyle: 'italic' }}>
                        Archived
                      </span>
                    )}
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
