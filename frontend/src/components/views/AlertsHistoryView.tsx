import React, { useState, useMemo } from 'react';
import {
  AlertTriangle,
  Zap,
  Activity,
  CheckCheck,
  Download
} from 'lucide-react';
import type { AlertWorkflowStatus, PoleId, PoleState, PersistentAlert } from '../../types/telemetry';
import { nodeLabel } from '../../state/nodes';
import { AlertsStatusHeader } from '../alerts/AlertsStatusHeader';
import { AlertsKpiStrip } from '../alerts/AlertsKpiStrip';
import { LiveIncidentsCard, type LiveIncidentItem } from '../alerts/LiveIncidentsCard';
import { AlertsFilterBar, type AlertStatusFilter } from '../alerts/AlertsFilterBar';
import { AlertsTable } from '../alerts/AlertsTable';
import { AlertsPagination } from '../alerts/AlertsPagination';

interface AlertsHistoryViewProps {
  downPoles: PoleId[];
  offlinePoles: PoleId[];
  poleStateMap: Record<PoleId, PoleState>;
  voltageHazardPoles?: PoleId[];
  mlAnomalyPoles?: PoleId[];
  isVoltageEmergency: boolean;
  audioMuted: boolean;
  onToggleMute: () => void;
  onSelectPole: (poleId: PoleId) => void;
  persistentAlerts: PersistentAlert[];
  unresolvedAlerts: PersistentAlert[];
  onAssignAlert?: (id: number, assignedTo: string, notes?: string) => void;
  onUpdateAlertStatus?: (id: number, status: AlertWorkflowStatus, operator?: string, notes?: string) => void;
  onResolveAlert: (id: number) => void;
  onResolveSelected?: (ids: number[]) => void;
  onResolveAll?: (poleId?: PoleId) => void;
  onRefreshAlerts?: () => void;
  isLoadingAlerts?: boolean;
}

export const AlertsHistoryView: React.FC<AlertsHistoryViewProps> = ({
  downPoles,
  offlinePoles,
  voltageHazardPoles = [],
  mlAnomalyPoles = [],
  isVoltageEmergency,
  audioMuted,
  onToggleMute,
  onSelectPole,
  persistentAlerts,
  unresolvedAlerts,
  onAssignAlert,
  onUpdateAlertStatus,
  onResolveAlert,
  onResolveSelected
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedPoleFilter, setSelectedPoleFilter] = useState<PoleId | 'all'>('all');
  const [selectedSeverityFilter, setSelectedSeverityFilter] = useState<'all' | 'critical' | 'warning' | 'info'>('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<AlertStatusFilter>('all');
  const [activeTab, setActiveTab] = useState<'unresolved' | 'all'>('unresolved');

  // Multi-select state for bulk resolution
  const [selectedAlertIds, setSelectedAlertIds] = useState<Set<number>>(new Set());

  // Pagination state
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Real-time calculated incidents (from live telemetry states)
  const realTimeIncidents: LiveIncidentItem[] = useMemo(() => [
    ...(isVoltageEmergency && voltageHazardPoles.length > 0 ? [{
      id: 'voltage',
      title: 'Voltage Hazard (>5 V)',
      severity: 'critical' as const,
      description: 'Voltage detected at the node. Keep clear and isolate power.',
      poles: voltageHazardPoles,
      icon: Zap
    }] : []),
    ...(downPoles.length > 0 ? [{
      id: 'down',
      title: 'Node tilted or fallen',
      severity: 'critical' as const,
      description: 'The tilt switch or tilt angle shows the pole is no longer upright.',
      poles: downPoles,
      icon: AlertTriangle
    }] : []),
    ...(mlAnomalyPoles.length > 0 ? [{
      id: 'ml_anomaly',
      title: 'Unusual sensor pattern',
      severity: 'warning' as const,
      description: 'The anomaly model flagged readings that do not match normal behaviour.',
      poles: mlAnomalyPoles,
      icon: Activity
    }] : []),
    ...(offlinePoles.length > 0 ? [{
      id: 'offline',
      title: 'Node not reporting',
      severity: 'warning' as const,
      description: 'No data for more than 7 seconds. Check power and radio range.',
      poles: offlinePoles,
      icon: AlertTriangle
    }] : [])
  ], [
    isVoltageEmergency,
    voltageHazardPoles,
    downPoles,
    mlAnomalyPoles,
    offlinePoles
  ]);

  const filteredAlerts = useMemo(() => {
    return persistentAlerts.filter((item) => {
      if (activeTab === 'unresolved' && item.status === 'RESOLVED') {
        return false;
      }

      // Status filter
      if (selectedStatusFilter !== 'all' && item.status !== selectedStatusFilter) {
        return false;
      }

      // Pole filter
      if (selectedPoleFilter !== 'all' && item.pole_id !== selectedPoleFilter) {
        return false;
      }

      // Severity filter
      if (selectedSeverityFilter !== 'all' && item.severity !== selectedSeverityFilter) {
        return false;
      }

      // Query search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = item.title.toLowerCase().includes(q);
        const matchesDesc = (item.description || '').toLowerCase().includes(q);
        const matchesType = item.alert_type.toLowerCase().includes(q);
        const matchesPole = nodeLabel(item.pole_id).toLowerCase().includes(q);
        if (!matchesTitle && !matchesDesc && !matchesType && !matchesPole) {
          return false;
        }
      }

      return true;
    });
  }, [persistentAlerts, activeTab, selectedStatusFilter, selectedPoleFilter, selectedSeverityFilter, searchQuery]);

  // Reset page when filters change
  const filterKey = JSON.stringify([searchQuery, selectedPoleFilter, selectedSeverityFilter, selectedStatusFilter, activeTab, pageSize]);
  const [pagedKey, setPagedKey] = useState(filterKey);
  if (pagedKey !== filterKey) {
    setPagedKey(filterKey);
    setCurrentPage(1);
  }

  // Paginated alerts slice
  const totalCount = filteredAlerts.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const validCurrentPage = Math.min(currentPage, totalPages);

  const paginatedAlerts = useMemo(() => {
    const startIndex = (validCurrentPage - 1) * pageSize;
    return filteredAlerts.slice(startIndex, startIndex + pageSize);
  }, [filteredAlerts, validCurrentPage, pageSize]);

  // Calculate range label: e.g. "10 out of 100", "20 out of 100"
  const rangeDisplay = useMemo(() => {
    if (totalCount === 0) return '0 out of 0';
    const end = Math.min(validCurrentPage * pageSize, totalCount);
    return `${end} out of ${totalCount}`;
  }, [validCurrentPage, pageSize, totalCount]);

  // Multi-select handlers
  const handleToggleSelectAll = () => {
    const unresolvedOnPage = paginatedAlerts.filter(a => a.status !== 'RESOLVED');
    const allSelected = unresolvedOnPage.length > 0 && unresolvedOnPage.every(a => selectedAlertIds.has(a.id));

    const next = new Set(selectedAlertIds);
    if (allSelected) {
      unresolvedOnPage.forEach(a => next.delete(a.id));
    } else {
      unresolvedOnPage.forEach(a => next.add(a.id));
    }
    setSelectedAlertIds(next);
  };

  const handleToggleSelect = (id: number) => {
    const next = new Set(selectedAlertIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedAlertIds(next);
  };

  const handleResolveSelected = () => {
    const idsToResolve = Array.from(selectedAlertIds);
    if (idsToResolve.length === 0) return;
    if (onResolveSelected) {
      onResolveSelected(idsToResolve);
    } else {
      idsToResolve.forEach(id => onResolveAlert(id));
    }
    setSelectedAlertIds(new Set());
  };

  // Export alerts to CSV
  const handleExportCSV = () => {
    if (filteredAlerts.length === 0) return;

    const headers = ['ID', 'Node', 'Severity', 'Status', 'Assigned To', 'Notes', 'Alert Type', 'Title', 'Description', 'Trigger Value', 'Unit', 'Triggered At', 'Resolved At', 'Resolved By'];
    const rows = filteredAlerts.map((a) => [
      a.id,
      nodeLabel(a.pole_id),
      a.severity.toUpperCase(),
      a.status,
      a.assigned_to || '',
      `"${(a.notes || '').replace(/"/g, '""')}"`,
      a.alert_type,
      `"${(a.title || '').replace(/"/g, '""')}"`,
      `"${(a.description || '').replace(/"/g, '""')}"`,
      a.trigger_value !== null ? a.trigger_value : '',
      a.unit || '',
      a.triggered_at || '',
      a.resolved_at || '',
      a.resolved_by || ''
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `civic-aegis_alerts_history_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const criticalCount = persistentAlerts.filter(a => a.severity === 'critical' && a.status !== 'RESOLVED').length;
  const warningCount = persistentAlerts.filter(a => a.severity === 'warning' && a.status !== 'RESOLVED').length;
  const resolvedCount = persistentAlerts.filter(a => a.status === 'RESOLVED').length;

  const unresolvedOnCurrentPageCount = paginatedAlerts.filter(a => a.status !== 'RESOLVED').length;
  const isAllPageSelected = unresolvedOnCurrentPageCount > 0 && paginatedAlerts.filter(a => a.status !== 'RESOLVED').every(a => selectedAlertIds.has(a.id));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Incident Status & Audio Siren Controls */}
      <AlertsStatusHeader
        unresolvedAlerts={unresolvedAlerts}
        liveHazardsCount={realTimeIncidents.length}
        audioMuted={audioMuted}
        onToggleMute={onToggleMute}
      />

      {/* KPI Metric Strip */}
      <AlertsKpiStrip
        criticalCount={criticalCount}
        warningCount={warningCount}
        liveCount={realTimeIncidents.length}
        resolvedCount={resolvedCount}
      />

      {/* Real-Time Active Critical Conditions (Only shown when active incidents exist) */}
      <LiveIncidentsCard
        incidents={realTimeIncidents}
        onSelectPole={onSelectPole}
      />

      {/* SECTION 2: Persistent Alerts History & Resolution Center */}
      <div style={{
        backgroundColor: '#ffffff',
        border: '1px solid #e6edf5',
        borderRadius: '14px',
        padding: '20px 24px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        boxShadow: '0 6px 24px rgba(15, 45, 90, 0.06), 0 1px 2px rgba(15, 45, 90, 0.04)'
      }}>
        {/* Navigation & Controls Bar */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px',
          borderBottom: '1px solid #f1f5f9',
          paddingBottom: '16px'
        }}>
          {/* Tab Selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', backgroundColor: '#f5f8fc', padding: '4px', borderRadius: '8px', border: '1px solid #e6edf5' }}>
            <button
              onClick={() => setActiveTab('unresolved')}
              style={{
                padding: '6px 14px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: '600',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: activeTab === 'unresolved' ? '#ffffff' : 'transparent',
                color: activeTab === 'unresolved' ? '#0f172a' : '#64748b',
                boxShadow: activeTab === 'unresolved' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                transition: 'all 0.15s ease',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <span>Unresolved Action Items</span>
              <span style={{
                fontSize: '11px',
                padding: '1px 6px',
                borderRadius: '9999px',
                backgroundColor: unresolvedAlerts.length > 0 ? '#fef2f2' : '#f1f5f9',
                color: unresolvedAlerts.length > 0 ? '#dc2626' : '#64748b',
                fontWeight: '700'
              }}>
                {unresolvedAlerts.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('all')}
              style={{
                padding: '6px 14px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: '600',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: activeTab === 'all' ? '#ffffff' : 'transparent',
                color: activeTab === 'all' ? '#0f172a' : '#64748b',
                boxShadow: activeTab === 'all' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                transition: 'all 0.15s ease',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <span>Full Historical Audit Log</span>
              <span style={{
                fontSize: '11px',
                padding: '1px 6px',
                borderRadius: '9999px',
                backgroundColor: '#f1f5f9',
                color: '#64748b',
                fontWeight: '700'
              }}>
                {persistentAlerts.length}
              </span>
            </button>
          </div>

          {/* Action buttons (Multi-select resolve & Export CSV) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {selectedAlertIds.size > 0 && (
              <button
                onClick={handleResolveSelected}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  border: '1px solid #10b981',
                  backgroundColor: '#ecfdf5',
                  color: '#059669',
                  fontSize: '12px',
                  fontWeight: '600',
                  cursor: 'pointer',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                  transition: 'all 0.15s ease'
                }}
              >
                <CheckCheck style={{ width: '15px', height: '15px' }} />
                Resolve Selected ({selectedAlertIds.size})
              </button>
            )}

            <button
              onClick={handleExportCSV}
              disabled={filteredAlerts.length === 0}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 12px',
                borderRadius: '8px',
                border: '1px solid #d5dfeb',
                backgroundColor: '#ffffff',
                color: '#334155',
                fontSize: '12px',
                fontWeight: '600',
                cursor: filteredAlerts.length === 0 ? 'not-allowed' : 'pointer',
                opacity: filteredAlerts.length === 0 ? 0.5 : 1
              }}
            >
              <Download style={{ width: '13px', height: '13px' }} />
              Export CSV ({filteredAlerts.length})
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <AlertsFilterBar
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          selectedPoleFilter={selectedPoleFilter}
          setSelectedPoleFilter={setSelectedPoleFilter}
          selectedSeverityFilter={selectedSeverityFilter}
          setSelectedSeverityFilter={setSelectedSeverityFilter}
          selectedStatusFilter={selectedStatusFilter}
          setSelectedStatusFilter={setSelectedStatusFilter}
          activeTab={activeTab}
          pageSize={pageSize}
          setPageSize={setPageSize}
        />

        {/* Alerts Table */}
        <AlertsTable
          paginatedAlerts={paginatedAlerts}
          isAllPageSelected={isAllPageSelected}
          onToggleSelectAll={handleToggleSelectAll}
          unresolvedOnCurrentPageCount={unresolvedOnCurrentPageCount}
          selectedAlertIds={selectedAlertIds}
          onToggleSelect={handleToggleSelect}
          onSelectPole={onSelectPole}
          onAssignAlert={onAssignAlert}
          onUpdateAlertStatus={onUpdateAlertStatus}
          onResolveAlert={onResolveAlert}
          activeTab={activeTab}
        />

        {/* Pagination & Count Navigation Bar */}
        <AlertsPagination
          rangeDisplay={rangeDisplay}
          currentPage={validCurrentPage}
          totalPages={totalPages}
          onPageChange={setCurrentPage}
        />

      </div>
    </div>
  );
};
